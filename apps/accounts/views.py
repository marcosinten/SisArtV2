import logging

from django.conf import settings
from django.contrib import messages
from django.contrib.auth import login
from django.contrib.auth.mixins import LoginRequiredMixin
from django.contrib.auth.tokens import default_token_generator
from django.contrib.auth.views import LoginView, PasswordResetView
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models.functions import Lower
from django.http import JsonResponse
from django.shortcuts import redirect, render, resolve_url
from django.urls import reverse_lazy
from django.utils.encoding import force_str
from django.utils.http import url_has_allowed_host_and_scheme, urlsafe_base64_decode
from django.utils.text import slugify
from django.views import View
from django.views.generic import CreateView, UpdateView

from config import ratelimit
from .forms import CustomPasswordResetForm, UserLoginForm, UserProfileUpdateForm, UserSignUpForm
from .models import User

# Fuerza bruta: por cuenta+IP y por IP sola, en ventanas de 15 minutos
LOGIN_WINDOW = 15 * 60
LOGIN_LIMIT_PER_ACCOUNT = 8
LOGIN_LIMIT_PER_IP = 30
LOGIN_LOCKED_MESSAGE = 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.'

# Recuperar contraseña: cada envío gasta cupo del servicio de correo
RESET_WINDOW = 60 * 60
RESET_LIMIT_PER_EMAIL = 3
RESET_LIMIT_PER_IP = 10
RESET_LIMIT_MESSAGE = 'Ya pediste varios enlaces. Revisa tu bandeja (y la carpeta de spam) o inténtalo dentro de una hora.'
RESET_SEND_FAILED = ('No pudimos enviar el correo en este momento. Inténtalo en unos minutos '
                     'o escríbenos por WhatsApp y te ayudamos.')

logger = logging.getLogger(__name__)


class AjaxLoginView(LoginView):
    authentication_form = UserLoginForm

    def _limit_keys(self):
        ip = ratelimit.client_ip(self.request)
        username = (self.request.POST.get('username') or '').strip().lower()
        return ip, f'{ip}|{username}'

    def post(self, request, *args, **kwargs):
        ip, account = self._limit_keys()
        if ratelimit.is_limited('login', account, LOGIN_LIMIT_PER_ACCOUNT, LOGIN_WINDOW) \
                or ratelimit.is_limited('login-ip', ip, LOGIN_LIMIT_PER_IP, LOGIN_WINDOW):
            if request.headers.get('x-requested-with') == 'XMLHttpRequest':
                return JsonResponse({'status': 'error', 'errors': {
                    '__all__': [{'message': LOGIN_LOCKED_MESSAGE, 'code': 'rate_limited'}]
                }}, status=429)
            form = self.get_form()
            form.add_error(None, LOGIN_LOCKED_MESSAGE)
            return self.render_to_response(self.get_context_data(form=form), status=429)
        return super().post(request, *args, **kwargs)

    def form_valid(self, form):
        ratelimit.reset('login', self._limit_keys()[1])
        response = super().form_valid(form)
        if self.request.headers.get('x-requested-with') == 'XMLHttpRequest':
            return JsonResponse({
                'status': 'success',
                'redirect_url': self.get_success_url()
            })
        return response

    def form_invalid(self, form):
        ip, account = self._limit_keys()
        ratelimit.hit('login', account, LOGIN_WINDOW)
        ratelimit.hit('login-ip', ip, LOGIN_WINDOW)
        if self.request.headers.get('x-requested-with') == 'XMLHttpRequest':
            return JsonResponse({
                'status': 'error',
                'errors': form.errors.get_json_data()
            }, status=400)
        return super().form_invalid(form)


def _lookup_limited(request):
    """Las comprobaciones de usuario/correo libres permiten enumerar cuentas:
    se limitan a 60 por minuto y por IP."""
    ip = ratelimit.client_ip(request)
    if ratelimit.is_limited('lookup', ip, 60, 60):
        return True
    ratelimit.hit('lookup', ip, 60)
    return False


class SignUpView(CreateView):
    form_class = UserSignUpForm
    template_name = 'registration/signup.html'

    def get_redirect_url(self):
        redirect_to = self.request.POST.get('next') or self.request.GET.get('next', '')
        if redirect_to and url_has_allowed_host_and_scheme(
            url=redirect_to,
            allowed_hosts={self.request.get_host()},
            require_https=self.request.is_secure(),
        ):
            return redirect_to
        return ''

    def get_success_url(self):
        return self.get_redirect_url() or resolve_url(settings.LOGIN_REDIRECT_URL)

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['next'] = self.get_redirect_url()
        return context

    def form_valid(self, form):
        user = form.save(commit=False)
        user.is_active = True
        user.is_email_verified = True
        try:
            with transaction.atomic():
                user.save()
        except IntegrityError:
            if User.objects.filter(username__iexact=user.username).exists():
                form.add_error('username', 'Este nombre de usuario ya está en uso.')
                return self.form_invalid(form)
            raise
        login(
            self.request,
            user,
            backend='apps.accounts.backends.EmailOrUsernameModelBackend',
        )
        messages.success(self.request, 'Tu cuenta fue creada correctamente. ¡Bienvenido!')
        return redirect(self.get_success_url())


class VerifyEmailView(View):
    def get(self, request, uidb64, token):
        try:
            uid = force_str(urlsafe_base64_decode(uidb64))
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            user = None

        if user is not None and default_token_generator.check_token(user, token):
            user.is_active = True
            user.is_email_verified = True
            user.save()
            messages.success(request, "¡Tu correo ha sido verificado! Ya puedes iniciar sesión.")
            return redirect('accounts:login')
        else:
            return render(request, 'registration/verification_invalid.html')


class UserProfileUpdateView(LoginRequiredMixin, UpdateView):
    model = User
    form_class = UserProfileUpdateForm
    template_name = 'registration/profile_update.html'
    success_url = reverse_lazy('dahsboard:client_dashboard')

    def get_object(self):
        return self.request.user

    def form_valid(self, form):
        messages.success(self.request, "Tu perfil ha sido actualizado correctamente.")
        return super().form_valid(form)


def check_username(request):
    if _lookup_limited(request):
        return JsonResponse({'error': 'Demasiadas consultas. Espera un minuto.'}, status=429)
    username = request.GET.get('username', '').strip()
    first_name = slugify(request.GET.get('first_name', '')).replace('-', '')[:60]
    last_name = slugify(request.GET.get('last_name', '')).replace('-', '')[:60]

    suggestions = []
    if first_name and last_name:
        abbreviation_stems = list(dict.fromkeys([
            f'{first_name[0]}{last_name}',
            f'{first_name}{last_name[0]}',
            f'{first_name[:3]}{last_name[:3]}',
            f'{first_name[0]}{last_name[:3]}',
        ]))
        underscore_stems = list(dict.fromkeys([
            f'{first_name}_{last_name}',
            f'{first_name[0]}_{last_name}',
            f'{first_name}_{last_name[0]}',
        ]))
        abbreviation_candidates = abbreviation_stems + [
            f'{stem}{number}'
            for number in range(2, 61)
            for stem in abbreviation_stems
        ]
        underscore_candidates = underscore_stems + [
            f'{stem}{number}'
            for number in range(2, 61)
            for stem in underscore_stems
        ]
        numbered_candidates = [
            f'{first_name}{last_name}{number}' for number in range(1, 61)
        ]
        candidate_groups = [
            abbreviation_candidates,
            underscore_candidates,
            numbered_candidates,
        ]
        candidates = list(dict.fromkeys(
            candidate
            for group in candidate_groups
            for candidate in group
        ))
        taken = set(
            User.objects.annotate(username_lower=Lower('username'))
            .filter(username_lower__in=candidates)
            .values_list('username_lower', flat=True)
        )
        for group in candidate_groups:
            suggestion = next(
                (candidate for candidate in group if candidate not in taken and candidate not in suggestions),
                None,
            )
            if suggestion:
                suggestions.append(suggestion)

    is_valid = True
    error = ''
    if username:
        try:
            UnicodeUsernameValidator()(username)
        except ValidationError:
            is_valid = False
            error = 'Usa solo letras, números y los caracteres @, ., +, - o _.'
        if len(username) > 150:
            is_valid = False
            error = 'El usuario no puede superar 150 caracteres.'

    return JsonResponse({
        'is_taken': bool(username and User.objects.filter(username__iexact=username).exists()),
        'is_valid': is_valid,
        'error': error,
        'suggestions': suggestions,
    })


def check_email(request):
    if _lookup_limited(request):
        return JsonResponse({'error': 'Demasiadas consultas. Espera un minuto.'}, status=429)
    email = request.GET.get('email', None)
    if email is None or email.strip() == '':
        return JsonResponse({'is_taken': False})
    data = {'is_taken': User.objects.filter(email__iexact=email).exists()}
    return JsonResponse(data)


class SisartPasswordResetView(PasswordResetView):
    """Envía el enlace para cambiar la contraseña. Si el servicio de correo
    falla lo dice (y queda en los registros); además limita los envíos."""
    template_name = 'registration/password_reset_form.html'
    email_template_name = 'registration/password_reset_email.html'
    subject_template_name = 'registration/password_reset_subject.txt'
    success_url = reverse_lazy('accounts:password_reset_done')
    form_class = CustomPasswordResetForm

    def form_valid(self, form):
        email = form.cleaned_data['email'].lower()
        ip = ratelimit.client_ip(self.request)
        if ratelimit.is_limited('reset', email, RESET_LIMIT_PER_EMAIL, RESET_WINDOW) \
                or ratelimit.is_limited('reset-ip', ip, RESET_LIMIT_PER_IP, RESET_WINDOW):
            form.add_error('email', RESET_LIMIT_MESSAGE)
            return self.form_invalid(form)
        ratelimit.hit('reset', email, RESET_WINDOW)
        ratelimit.hit('reset-ip', ip, RESET_WINDOW)
        try:
            return super().form_valid(form)
        except Exception:
            logger.exception('No se pudo enviar el correo para cambiar la contraseña')
            form.add_error('email', RESET_SEND_FAILED)
            return self.form_invalid(form)
