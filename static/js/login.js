(function () {
  'use strict';

  var form = document.getElementById('loginForm');
  if (!form) return;

  var identityInput = document.getElementById('identityInput');
  var passwordInput = document.getElementById('passInput');
  var identityMessage = document.getElementById('msgLoginIdentity');
  var passwordMessage = document.getElementById('msgLoginPassword');
  var formError = document.getElementById('loginError');
  var submitButton = document.getElementById('loginBtn');

  function setFieldError(input, messageElement, message) {
    input.closest('.iw').classList.add('is-invalid');
    input.setAttribute('aria-invalid', 'true');
    messageElement.textContent = message || '';
    messageElement.classList.toggle('show', Boolean(message));
  }

  function clearFieldError(input, messageElement) {
    input.closest('.iw').classList.remove('is-invalid');
    input.setAttribute('aria-invalid', 'false');
    messageElement.textContent = '';
    messageElement.classList.remove('show');
  }

  function showFormError(message) {
    formError.textContent = message;
    formError.classList.add('is-visible');
  }

  function clearFormError() {
    formError.classList.remove('is-visible');
  }

  function firstMessage(errors, fallback) {
    return errors && errors[0] && errors[0].message ? errors[0].message : fallback;
  }

  document.querySelectorAll('.togglePassBtn').forEach(function (button) {
    button.addEventListener('click', function () {
      var icon = button.querySelector('.eyeIcon');
      var willShow = passwordInput.type === 'password';
      passwordInput.type = willShow ? 'text' : 'password';
      button.setAttribute('aria-label', willShow ? 'Ocultar contraseña' : 'Mostrar contraseña');
      icon.innerHTML = willShow
        ? '<path d="M3 3l18 18"/><path d="M10.6 10.7A2 2 0 0 0 13.3 13.4"/><path d="M9.9 4.4A10.8 10.8 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2M6.6 6.7A18.7 18.7 0 0 0 1 12s4 8 11 8a10.8 10.8 0 0 0 5.4-1.4"/>'
        : '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z"/><circle cx="12" cy="12" r="3"/>';
    });
  });

  [[identityInput, identityMessage], [passwordInput, passwordMessage]].forEach(function (field) {
    field[0].addEventListener('input', function () {
      if (form.dataset.sharedError === 'true') {
        clearFieldError(identityInput, identityMessage);
        clearFieldError(passwordInput, passwordMessage);
        delete form.dataset.sharedError;
      } else {
        clearFieldError(field[0], field[1]);
      }
      clearFormError();
    });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearFieldError(identityInput, identityMessage);
    clearFieldError(passwordInput, passwordMessage);
    clearFormError();

    var isValid = true;
    if (!identityInput.value.trim()) {
      setFieldError(identityInput, identityMessage, 'Ingresa tu usuario o correo.');
      isValid = false;
    }
    if (!passwordInput.value) {
      setFieldError(passwordInput, passwordMessage, 'Ingresa tu contraseña.');
      isValid = false;
    }
    if (!isValid) {
      (identityInput.value.trim() ? passwordInput : identityInput).focus();
      return;
    }

    submitButton.disabled = true;
    submitButton.classList.add('loading');
    submitButton.querySelector('span').textContent = 'Ingresando...';

    fetch(window.location.href, {
      method: 'POST',
      body: new FormData(form),
      headers: { 'X-Requested-With': 'XMLHttpRequest' }
    })
      .then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok) throw data;
          return data;
        });
      })
      .then(function (data) {
        if (data.status === 'success') window.location.assign(data.redirect_url);
      })
      .catch(function (data) {
        submitButton.disabled = false;
        submitButton.classList.remove('loading');
        submitButton.querySelector('span').textContent = 'Iniciar sesión';

        var errors = data && data.errors ? data.errors : {};
        if (errors.username) {
          setFieldError(identityInput, identityMessage, firstMessage(errors.username, 'Revisa este campo.'));
        }
        if (errors.password) {
          setFieldError(passwordInput, passwordMessage, firstMessage(errors.password, 'Revisa este campo.'));
        }
        if (errors.__all__) {
          identityInput.closest('.iw').classList.add('is-invalid');
          passwordInput.closest('.iw').classList.add('is-invalid');
          identityInput.setAttribute('aria-invalid', 'true');
          passwordInput.setAttribute('aria-invalid', 'true');
          form.dataset.sharedError = 'true';
          showFormError(firstMessage(errors.__all__, 'No pudimos iniciar sesión. Revisa tus credenciales.'));
        } else if (!errors.username && !errors.password) {
          showFormError('No pudimos conectar con el servidor. Intenta nuevamente.');
        }
        triggerErrorAnimation();
      });
  });

  var frames = window.FLOWER_FRAMES || [];
  var stage = document.getElementById('flowerStage');
  var glow = document.getElementById('bloomGlow');
  var frameElements = [];
  var currentFrame = 0;
  var animationTimer = null;

  frames.forEach(function (frame) {
    var element = document.createElement('div');
    element.className = 'flower-frame';
    element.innerHTML = frame;
    stage.appendChild(element);
    frameElements.push(element);
  });
  if (frameElements[0]) frameElements[0].classList.add('active');

  function updateGlow(index) {
    if (!glow || frames.length < 2) return;
    var opacity = .12 + (index / (frames.length - 1)) * .24;
    glow.style.background = 'radial-gradient(circle, rgba(253,249,247,' + opacity + ') 0%, transparent 68%)';
  }

  function goToFrame(target) {
    if (!frameElements.length) return;
    window.clearInterval(animationTimer);
    target = Math.max(0, Math.min(frameElements.length - 1, target));
    if (currentFrame === target) return;
    var step = currentFrame < target ? 1 : -1;
    animationTimer = window.setInterval(function () {
      if (currentFrame === target) {
        window.clearInterval(animationTimer);
        return;
      }
      frameElements[currentFrame].classList.remove('active');
      currentFrame += step;
      frameElements[currentFrame].classList.add('active');
      updateGlow(currentFrame);
    }, 42);
  }

  function updateAnimation() {
    var target = 0;
    if (identityInput.value.trim()) target = Math.min(12, frames.length - 1);
    if (passwordInput.value) target = Math.min(24, frames.length - 1);
    goToFrame(Math.max(0, target));
  }

  function triggerErrorAnimation() {
    if (!frameElements.length) return;
    window.clearInterval(animationTimer);
    frameElements[currentFrame].classList.remove('active');
    currentFrame = 0;
    frameElements[currentFrame].classList.add('active');
    updateGlow(currentFrame);
  }

  identityInput.addEventListener('input', updateAnimation);
  passwordInput.addEventListener('input', updateAnimation);
  updateAnimation();
})();
