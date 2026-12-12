from django import forms
from django.contrib.auth.forms import (
    AuthenticationForm,
    PasswordResetForm,
    UserCreationForm,
    UsernameField,
)
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.mail import EmailMultiAlternatives
from django.template import loader

from .models import User


class UserLoginForm(AuthenticationForm):
    error_messages = {
        'invalid_login': 'El usuario, correo o contraseña no son correctos.',
        'inactive': 'Esta cuenta está inactiva.',
    }

    def __init__(self, request=None, *args, **kwargs):
        super().__init__(request, *args, **kwargs)
        self.fields['username'].label = 'Usuario o correo'
        self.fields['username'].max_length = 254
        self.fields['username'].widget.attrs['maxlength'] = 254
        self.fields['username'].error_messages['required'] = 'Ingresa tu usuario o correo.'
        self.fields['password'].label = 'Contraseña'
        self.fields['password'].error_messages['required'] = 'Ingresa tu contraseña.'


class UserSignUpForm(UserCreationForm):
    username = UsernameField(
        label='Usuario',
        max_length=150,
        validators=[UnicodeUsernameValidator(
            message='Usa solo letras, números y los caracteres @, ., +, - o _.',
        )],
        error_messages={
            'required': 'Elige un nombre de usuario.',
            'max_length': 'El usuario no puede superar 150 caracteres.',
        },
    )
    first_name = forms.CharField(
        label='Nombre',
        max_length=150,
        required=True,
        error_messages={'required': 'Ingresa tu nombre.'},
    )
    last_name = forms.CharField(
        label='Apellido',
        max_length=150,
        required=True,
        error_messages={'required': 'Ingresa tu apellido.'},
    )
    email = forms.EmailField(
        label='Correo electrónico',
        max_length=254,
        required=True,
        error_messages={
            'required': 'Ingresa tu correo electrónico.',
            'invalid': 'Ingresa un correo electrónico válido.',
        },
    )
    error_messages = {
        'password_mismatch': 'Las contraseñas no coinciden.',
    }

    class Meta(UserCreationForm.Meta):
        model = User
        fields = UserCreationForm.Meta.fields + ('first_name', 'last_name', 'email')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['password1'].error_messages['required'] = 'Crea una contraseña.'
        self.fields['password2'].error_messages['required'] = 'Confirma tu contraseña.'

    def save(self, commit=True):
        user = super().save(commit=False)
        user.first_name = self.cleaned_data.get('first_name')
        user.last_name = self.cleaned_data.get('last_name')
        user.email = self.cleaned_data.get('email')
        if commit:
            user.save()
        return user

    def clean_password1(self):
        password = self.cleaned_data.get('password1')
        if password:
            if len(password) < 8:
                raise forms.ValidationError("La contraseña debe tener al menos 8 caracteres.")
            if not any(c.isupper() for c in password):
                raise forms.ValidationError("La contraseña debe incluir al menos una mayúscula.")
            if not any(c.islower() for c in password):
                raise forms.ValidationError("La contraseña debe incluir al menos una minúscula.")
            if not any(c.isdigit() for c in password):
                raise forms.ValidationError("La contraseña debe incluir al menos un número.")
            if not any(not c.isalnum() for c in password):
                raise forms.ValidationError("La contraseña debe incluir al menos un símbolo (ej: !@#$%^&*).")
        return password

    def clean_username(self):
        username = self.cleaned_data.get('username')
        if username and User.objects.filter(username__iexact=username).exists():
            raise forms.ValidationError('Este nombre de usuario ya está en uso.')
        return username

    def validate_password_for_user(self, user, password_field_name='password1'):
        super().validate_password_for_user(user, password_field_name)

    def clean_email(self):
        email = self.cleaned_data.get('email')
        if email and User.objects.filter(email__iexact=email).exists():
            raise forms.ValidationError('Este correo electrónico ya está registrado.')
        return email.lower() if email else email


class UserProfileUpdateForm(forms.ModelForm):
    first_name = forms.CharField(max_length=30, required=True, label="Nombre")
    last_name = forms.CharField(max_length=30, required=True, label="Apellido")
    email = forms.EmailField(max_length=254, required=True, label="Correo Electrónico")

    class Meta:
        model = User
        fields = ['first_name', 'last_name', 'email']

class CustomPasswordResetForm(PasswordResetForm):
    def clean_email(self):
        email = self.cleaned_data.get('email')
        if not User.objects.filter(email__iexact=email, is_active=True).exists():
            raise forms.ValidationError("No hay ninguna cuenta activa registrada con este correo electrónico.")
        return email

    def send_mail(self, subject_template_name, email_template_name, context,
                  from_email, to_email, html_email_template_name=None):
        """Como el de Django, pero sin tragarse el error: si el correo no sale,
        la vista se lo dice a la persona en vez de mostrar «te lo enviamos»."""
        subject = ''.join(loader.render_to_string(subject_template_name, context).splitlines())
        body = loader.render_to_string(email_template_name, context)
        message = EmailMultiAlternatives(subject, body, from_email, [to_email])
        if html_email_template_name is not None:
            message.attach_alternative(
                loader.render_to_string(html_email_template_name, context), 'text/html')
        message.send()
