from django.contrib.auth import BACKEND_SESSION_KEY, SESSION_KEY, get_user_model
from django.test import TestCase
from django.urls import reverse


User = get_user_model()


class UsernameAvailabilityTests(TestCase):
    def setUp(self):
        self.url = reverse('accounts:check_username')

    def test_username_check_is_case_insensitive(self):
        User.objects.create_user(username='AnaFloral', password='RosaSegura!2026')

        response = self.client.get(self.url, {'username': 'ANAFLORAL'})

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_taken'])
        self.assertTrue(response.json()['is_valid'])

    def test_invalid_username_returns_clear_validation_result(self):
        response = self.client.get(self.url, {'username': 'ana floral'})

        data = response.json()
        self.assertFalse(data['is_valid'])
        self.assertFalse(data['is_taken'])
        self.assertIn('letras', data['error'])

    def test_name_suggestions_are_normalized_and_available(self):
        User.objects.create_user(username='AnaGarcia', password='RosaSegura!2026')
        User.objects.create_user(username='ana.garcia', password='RosaSegura!2026')

        response = self.client.get(self.url, {
            'first_name': 'Ana María',
            'last_name': 'García',
        })

        suggestions = response.json()['suggestions']
        self.assertEqual(len(suggestions), 3)
        self.assertEqual(len(suggestions), len(set(suggestions)))
        self.assertEqual(suggestions[0], 'agarcia')
        self.assertIn('_', suggestions[1])
        self.assertTrue(any(character.isdigit() for character in suggestions[2]))
        for suggestion in suggestions:
            self.assertFalse(User.objects.filter(username__iexact=suggestion).exists())
            self.assertLessEqual(len(suggestion), 150)


class SignUpFlowTests(TestCase):
    def setUp(self):
        self.url = reverse('accounts:signup')
        self.valid_data = {
            'first_name': 'Ana',
            'last_name': 'García',
            'username': 'ana.floral',
            'email': 'ana@example.com',
            'password1': 'RosaSegura!2026',
            'password2': 'RosaSegura!2026',
        }

    def test_signup_logs_user_in_and_uses_login_destination(self):
        response = self.client.post(self.url, self.valid_data)

        self.assertRedirects(
            response,
            reverse('dahsboard:index'),
            fetch_redirect_response=False,
        )
        user = User.objects.get(username='ana.floral')
        self.assertEqual(self.client.session[SESSION_KEY], str(user.pk))
        self.assertEqual(
            self.client.session[BACKEND_SESSION_KEY],
            'apps.accounts.backends.EmailOrUsernameModelBackend',
        )
        self.assertTrue(user.is_active)
        self.assertTrue(user.is_email_verified)
        self.assertTrue(user.is_customer)

    def test_signup_honors_safe_next_destination(self):
        destination = reverse('accounts:perfil_update')
        data = {**self.valid_data, 'next': destination}

        response = self.client.post(self.url, data)

        self.assertRedirects(response, destination, fetch_redirect_response=False)
        self.assertIn(SESSION_KEY, self.client.session)

    def test_signup_rejects_external_next_destination(self):
        data = {**self.valid_data, 'next': 'https://example.org/steal-session'}

        response = self.client.post(self.url, data)

        self.assertRedirects(
            response,
            reverse('dahsboard:index'),
            fetch_redirect_response=False,
        )

    def test_invalid_signup_reports_only_failing_field_and_keeps_values(self):
        User.objects.create_user(
            username='Ana.Floral',
            email='other@example.com',
            password='RosaSegura!2026',
        )

        response = self.client.post(self.url, self.valid_data)

        self.assertEqual(response.status_code, 200)
        form = response.context['form']
        self.assertIn('username', form.errors)
        self.assertNotIn('first_name', form.errors)
        self.assertNotIn('last_name', form.errors)
        self.assertNotIn('email', form.errors)
        self.assertContains(response, 'value="Ana"')
        self.assertContains(response, 'Este nombre de usuario ya está en uso.')
        self.assertNotIn(SESSION_KEY, self.client.session)

    def test_email_uniqueness_is_case_insensitive(self):
        User.objects.create_user(
            username='existing',
            email='Ana@Example.com',
            password='RosaSegura!2026',
        )

        response = self.client.post(self.url, self.valid_data)

        self.assertEqual(response.status_code, 200)
        self.assertIn('email', response.context['form'].errors)
        self.assertContains(response, 'Este correo electrónico ya está registrado.')

    def test_signup_page_exposes_shared_ui_and_suggestion_region(self):
        response = self.client.get(self.url)

        self.assertContains(response, 'css/auth.css')
        self.assertContains(response, 'id="usernameSuggestions"')


class LoginAndLogoutFlowTests(TestCase):
    def setUp(self):
        self.login_url = reverse('accounts:login')
        self.password = 'RosaSegura!2026'
        self.user = User.objects.create_user(
            username='ana.floral',
            email='ana@example.com',
            password=self.password,
        )

    def test_ajax_login_by_email_keeps_existing_redirect_behavior(self):
        destination = reverse('accounts:perfil_update')
        response = self.client.post(
            f'{self.login_url}?next={destination}',
            {'username': 'ANA@EXAMPLE.COM', 'password': self.password},
            HTTP_X_REQUESTED_WITH='XMLHttpRequest',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'success')
        self.assertEqual(response.json()['redirect_url'], destination)
        self.assertEqual(self.client.session[SESSION_KEY], str(self.user.pk))

    def test_login_accepts_email_longer_than_username_limit(self):
        long_email = f"{'a' * 145}@example.com"
        self.user.email = long_email
        self.user.save(update_fields=['email'])

        response = self.client.post(
            self.login_url,
            {'username': long_email, 'password': self.password},
            HTTP_X_REQUESTED_WITH='XMLHttpRequest',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.session[SESSION_KEY], str(self.user.pk))

    def test_normal_login_fallback_still_redirects(self):
        response = self.client.post(self.login_url, {
            'username': self.user.username,
            'password': self.password,
        })

        self.assertRedirects(
            response,
            reverse('dahsboard:index'),
            fetch_redirect_response=False,
        )
        self.assertEqual(self.client.session[SESSION_KEY], str(self.user.pk))

    def test_invalid_ajax_login_returns_generic_spanish_error(self):
        response = self.client.post(
            self.login_url,
            {'username': self.user.username, 'password': 'incorrecta'},
            HTTP_X_REQUESTED_WITH='XMLHttpRequest',
        )

        self.assertEqual(response.status_code, 400)
        error = response.json()['errors']['__all__'][0]['message']
        self.assertEqual(error, 'El usuario, correo o contraseña no son correctos.')
        self.assertNotIn(SESSION_KEY, self.client.session)

    def test_login_page_uses_shared_auth_styles(self):
        response = self.client.get(self.login_url)

        self.assertContains(response, 'css/auth.css')
        self.assertContains(response, 'id="loginForm"')

    def test_post_logout_still_clears_session_and_redirects_home(self):
        self.client.force_login(self.user)

        response = self.client.post(reverse('accounts:logout'))

        self.assertRedirects(response, reverse('home'), fetch_redirect_response=False)
        self.assertNotIn(SESSION_KEY, self.client.session)


class PasswordResetEmailTests(TestCase):
    """El enlace para cambiar la contraseña sale por correo; si el servicio
    falla se avisa en pantalla en vez de decir «te lo enviamos»."""

    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        get_user_model().objects.create_user(
            username='vendedor', email='tienda@example.com', password='clave-larga-123')

    def _ask(self, email='tienda@example.com'):
        return self.client.post(reverse('accounts:password_reset'), {'email': email})

    def test_envia_el_enlace(self):
        from django.core import mail
        response = self._ask('TIENDA@example.com')
        self.assertRedirects(response, reverse('accounts:password_reset_done'))
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('/accounts/password-reset-confirm/', mail.outbox[0].body)

    def test_si_el_correo_falla_lo_dice(self):
        from unittest import mock
        with mock.patch('django.core.mail.EmailMultiAlternatives.send', side_effect=OSError('sin clave')), \
                self.assertLogs('apps.accounts', level='ERROR'):
            response = self._ask()
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'No pudimos enviar el correo')

    def test_limita_los_envios_por_correo(self):
        from django.core import mail
        for _ in range(3):
            self._ask()
        response = self._ask()
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Ya pediste varios enlaces')
        self.assertEqual(len(mail.outbox), 3)
