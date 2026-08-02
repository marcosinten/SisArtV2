(function () {
  'use strict';

  var form = document.getElementById('signupForm');
  if (!form) return;

  var registerButton = document.getElementById('registerBtn');
  var firstNameInput = document.getElementById('nameInput');
  var lastNameInput = document.getElementById('lastNameInput');
  var usernameInput = document.getElementById('userInput');
  var emailInput = document.getElementById('emailInput');
  var passwordInput = document.getElementById('passInput');
  var confirmInput = document.getElementById('passConfirmInput');
  var suggestionsBox = document.getElementById('usernameSuggestions');
  var suggestionsList = document.getElementById('usernameSuggestionsList');

  var messages = {
    firstName: document.getElementById('msgName'),
    lastName: document.getElementById('msgLastName'),
    username: document.getElementById('msgUser'),
    email: document.getElementById('msgEmail'),
    password: document.getElementById('msgPass'),
    confirm: document.getElementById('msgConfirm')
  };

  var timers = {};
  var usernameController = null;
  var suggestionsController = null;
  var emailController = null;
  var usernameAvailable = null;
  var emailAvailable = null;
  var emailPattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

  function endpointUrl(name, fallback) {
    return window.SISART_CONFIG && window.SISART_CONFIG[name]
      ? window.SISART_CONFIG[name]
      : fallback;
  }

  function setFieldState(input, state, messageElement, text) {
    if (!input) return;
    var wrapper = input.closest('.iw');
    wrapper.classList.toggle('is-valid', state === 'valid');
    wrapper.classList.toggle('is-invalid', state === 'invalid');
    input.setAttribute('aria-invalid', state === 'invalid' ? 'true' : 'false');

    if (!messageElement) return;
    messageElement.textContent = text || '';
    messageElement.classList.toggle('show', state === 'invalid' && Boolean(text));
  }

  function clearFieldState(input, messageElement) {
    setFieldState(input, 'neutral', messageElement, '');
  }

  function passwordError(value) {
    if (!value) return 'Crea una contraseña.';
    if (value.length < 8) return 'Usa al menos 8 caracteres.';
    if (!/\p{Lu}/u.test(value)) return 'Incluye al menos una mayúscula.';
    if (!/\p{Ll}/u.test(value)) return 'Incluye al menos una minúscula.';
    if (!/\p{N}/u.test(value)) return 'Incluye al menos un número.';
    if (!/[^\p{L}\p{N}]/u.test(value)) return 'Incluye al menos un símbolo.';
    return '';
  }

  function togglePassword(button) {
    var input = button.parentElement.querySelector('input');
    var icon = button.querySelector('.eyeIcon');
    var willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    button.setAttribute('aria-label', willShow ? 'Ocultar contraseña' : 'Mostrar contraseña');
    icon.innerHTML = willShow
      ? '<path d="M3 3l18 18"/><path d="M10.6 10.7A2 2 0 0 0 13.3 13.4"/><path d="M9.9 4.4A10.8 10.8 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2M6.6 6.7A18.7 18.7 0 0 0 1 12s4 8 11 8a10.8 10.8 0 0 0 5.4-1.4"/>'
      : '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z"/><circle cx="12" cy="12" r="3"/>';
  }

  document.querySelectorAll('.togglePassBtn').forEach(function (button) {
    button.addEventListener('click', function () {
      togglePassword(button);
    });
  });

  function renderSuggestions(suggestions) {
    suggestionsList.replaceChildren();
    if (!suggestions.length) {
      suggestionsBox.hidden = true;
      return;
    }

    suggestions.forEach(function (suggestion) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'suggestion-chip';
      button.textContent = suggestion;
      button.dataset.username = suggestion;
      button.setAttribute('aria-label', 'Usar el nombre de usuario ' + suggestion);
      button.addEventListener('click', function () {
        renderSuggestions([]);
        usernameInput.value = suggestion;
        usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
        usernameInput.focus();
      });
      suggestionsList.appendChild(button);
    });
    suggestionsBox.hidden = false;
  }

  function requestSuggestions() {
    window.clearTimeout(timers.suggestions);
    var firstName = firstNameInput.value.trim();
    var lastName = lastNameInput.value.trim();
    if (!firstName || !lastName) {
      if (suggestionsController) suggestionsController.abort();
      renderSuggestions([]);
      return;
    }

    timers.suggestions = window.setTimeout(function () {
      if (suggestionsController) suggestionsController.abort();
      suggestionsController = new AbortController();
      var url = new URL(
        endpointUrl('checkUsernameUrl', '/accounts/check-username/'),
        window.location.origin
      );
      url.searchParams.set('first_name', firstName);
      url.searchParams.set('last_name', lastName);

      fetch(url, { signal: suggestionsController.signal })
        .then(function (response) {
          if (!response.ok) throw new Error('No se pudieron consultar sugerencias.');
          return response.json();
        })
        .then(function (data) {
          if (firstName !== firstNameInput.value.trim() || lastName !== lastNameInput.value.trim()) return;
          renderSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        })
        .catch(function (error) {
          if (error.name !== 'AbortError') renderSuggestions([]);
        });
    }, 350);
  }

  function validateUsername() {
    window.clearTimeout(timers.username);
    usernameAvailable = null;
    var value = usernameInput.value.trim();
    if (!value) {
      clearFieldState(usernameInput, messages.username);
      return;
    }

    timers.username = window.setTimeout(function () {
      if (usernameController) usernameController.abort();
      usernameController = new AbortController();
      var url = new URL(
        endpointUrl('checkUsernameUrl', '/accounts/check-username/'),
        window.location.origin
      );
      url.searchParams.set('username', value);

      fetch(url, { signal: usernameController.signal })
        .then(function (response) {
          if (!response.ok) throw new Error('No se pudo validar el usuario.');
          return response.json();
        })
        .then(function (data) {
          if (value !== usernameInput.value.trim()) return;
          if (data.is_valid === false) {
            usernameAvailable = false;
            setFieldState(usernameInput, 'invalid', messages.username, data.error || 'El usuario no es válido.');
          } else if (data.is_taken) {
            usernameAvailable = false;
            setFieldState(usernameInput, 'invalid', messages.username, 'Este nombre de usuario ya está en uso.');
          } else {
            usernameAvailable = true;
            setFieldState(usernameInput, 'valid', messages.username, '');
          }
        })
        .catch(function (error) {
          if (error.name !== 'AbortError') clearFieldState(usernameInput, messages.username);
        });
    }, 350);
  }

  function validateEmail() {
    window.clearTimeout(timers.email);
    emailAvailable = null;
    var value = emailInput.value.trim();
    if (!value) {
      clearFieldState(emailInput, messages.email);
      return;
    }
    if (!emailPattern.test(value)) {
      emailAvailable = false;
      setFieldState(emailInput, 'invalid', messages.email, 'Ingresa un correo electrónico válido.');
      return;
    }

    timers.email = window.setTimeout(function () {
      if (emailController) emailController.abort();
      emailController = new AbortController();
      var url = new URL(
        endpointUrl('checkEmailUrl', '/accounts/check-email/'),
        window.location.origin
      );
      url.searchParams.set('email', value);

      fetch(url, { signal: emailController.signal })
        .then(function (response) {
          if (!response.ok) throw new Error('No se pudo validar el correo.');
          return response.json();
        })
        .then(function (data) {
          if (value !== emailInput.value.trim()) return;
          if (data.is_taken) {
            emailAvailable = false;
            setFieldState(emailInput, 'invalid', messages.email, 'Este correo electrónico ya está registrado.');
          } else {
            emailAvailable = true;
            setFieldState(emailInput, 'valid', messages.email, '');
          }
        })
        .catch(function (error) {
          if (error.name !== 'AbortError') clearFieldState(emailInput, messages.email);
        });
    }, 350);
  }

  [firstNameInput, lastNameInput].forEach(function (input, index) {
    input.addEventListener('input', function () {
      if (input.value.trim()) {
        setFieldState(input, 'valid', index === 0 ? messages.firstName : messages.lastName, '');
      } else {
        clearFieldState(input, index === 0 ? messages.firstName : messages.lastName);
      }
      requestSuggestions();
    });
  });

  usernameInput.addEventListener('input', validateUsername);
  emailInput.addEventListener('input', validateEmail);

  passwordInput.addEventListener('input', function () {
    var error = passwordError(passwordInput.value);
    if (!passwordInput.value) {
      clearFieldState(passwordInput, messages.password);
    } else {
      setFieldState(passwordInput, error ? 'invalid' : 'valid', messages.password, error);
    }
    if (confirmInput.value) confirmInput.dispatchEvent(new Event('input'));
  });

  confirmInput.addEventListener('input', function () {
    if (!confirmInput.value) {
      clearFieldState(confirmInput, messages.confirm);
    } else if (confirmInput.value !== passwordInput.value) {
      setFieldState(confirmInput, 'invalid', messages.confirm, 'Las contraseñas no coinciden.');
    } else {
      setFieldState(confirmInput, 'valid', messages.confirm, '');
    }
  });

  function validateBeforeSubmit() {
    var firstInvalid = null;

    function invalidate(input, messageElement, text) {
      setFieldState(input, 'invalid', messageElement, text);
      if (!firstInvalid) firstInvalid = input;
    }

    if (!firstNameInput.value.trim()) invalidate(firstNameInput, messages.firstName, 'Ingresa tu nombre.');
    if (!lastNameInput.value.trim()) invalidate(lastNameInput, messages.lastName, 'Ingresa tu apellido.');
    if (!usernameInput.value.trim()) {
      invalidate(usernameInput, messages.username, 'Elige un nombre de usuario.');
    } else if (usernameAvailable === false) {
      invalidate(usernameInput, messages.username, messages.username.textContent || 'Elige otro nombre de usuario.');
    }
    if (!emailInput.value.trim()) {
      invalidate(emailInput, messages.email, 'Ingresa tu correo electrónico.');
    } else if (!emailPattern.test(emailInput.value.trim())) {
      invalidate(emailInput, messages.email, 'Ingresa un correo electrónico válido.');
    } else if (emailAvailable === false) {
      invalidate(emailInput, messages.email, messages.email.textContent || 'Revisa este correo electrónico.');
    }

    var passwordMessage = passwordError(passwordInput.value);
    if (passwordMessage) invalidate(passwordInput, messages.password, passwordMessage);
    if (!confirmInput.value) {
      invalidate(confirmInput, messages.confirm, 'Confirma tu contraseña.');
    } else if (confirmInput.value !== passwordInput.value) {
      invalidate(confirmInput, messages.confirm, 'Las contraseñas no coinciden.');
    }

    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
  }

  form.addEventListener('submit', function (event) {
    if (!validateBeforeSubmit()) {
      event.preventDefault();
      return;
    }
    registerButton.disabled = true;
    registerButton.classList.add('loading');
    registerButton.querySelector('span').textContent = 'Creando cuenta...';
  });

  requestSuggestions();

  var frames = window.FLOWER_FRAMES || [];
  var ranges = [
    { start: 0, end: 4 },
    { start: 5, end: 8 },
    { start: 9, end: 12 },
    { start: 13, end: 16 },
    { start: 17, end: 20 },
    { start: 21, end: 24 }
  ];
  var labels = ['Nombre', 'Apellido', 'Usuario', 'Correo', 'Contraseña', 'Confirmación'];
  var stage = document.getElementById('flowerStage');
  var glow = document.getElementById('bloomGlow');
  var stageLabel = document.getElementById('stageLabel');
  var animationInputs = [firstNameInput, lastNameInput, usernameInput, emailInput, passwordInput, confirmInput];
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
      var fieldIndex = ranges.findIndex(function (range) {
        return currentFrame >= range.start && currentFrame <= range.end;
      });
      if (fieldIndex >= 0 && stageLabel) stageLabel.textContent = labels[fieldIndex];
      updateGlow(currentFrame);
    }, 40);
  }

  function updateAnimation() {
    var lastFilled = -1;
    animationInputs.forEach(function (input, index) {
      if (input.value.trim()) lastFilled = index;
    });
    goToFrame(lastFilled < 0 ? 0 : ranges[lastFilled].end);
  }

  animationInputs.forEach(function (input) {
    input.addEventListener('input', updateAnimation);
    input.addEventListener('focus', updateAnimation);
  });
  updateAnimation();
})();
