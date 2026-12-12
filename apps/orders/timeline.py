"""Pasos de la línea de seguimiento que ve el cliente."""
from django.utils import timezone

FLOW = ['pending', 'confirmed', 'preparing', 'ready', 'delivered']

STEPS = {
    'pending': ('Solicitud enviada',
                'Recibimos tu pedido.', ''),
    'confirmed': ('Anticipo pagado',
                  'Tu pedido está confirmado.',
                  'Paga el anticipo para confirmar tu pedido. Te escribimos por WhatsApp.'),
    'preparing': ('En preparación',
                  'Estamos haciendo tu pedido a mano.',
                  'Empezamos a hacerlo cuando esté confirmado.'),
    'ready': ('Listo para entregar',
              'Tu pedido está terminado.',
              'Te avisamos cuando esté terminado.'),
    'delivered': ('Entregado',
                  '¡Gracias por tu compra!',
                  'Coordinamos la entrega por WhatsApp.'),
}


def tracking_steps(order):
    """Lista de pasos: key, title, text, state (done/current/todo/cancelled), time, is_next."""
    reached = {}
    for event in order.status_events.all():
        reached[event.status] = event.created_at   # el último paso por cada estado
    reached.setdefault('pending', order.created_at)

    cancelled = order.status == 'cancelled'
    if cancelled:
        cur = max((FLOW.index(s) for s in reached if s in FLOW), default=0)
    else:
        cur = FLOW.index(order.status) if order.status in FLOW else 0

    steps = []
    for i, key in enumerate(FLOW):
        if cancelled and i > cur:
            break
        title, done_text, todo_text = STEPS[key]
        if i < cur or (i == cur and (cancelled or key == 'delivered')):
            state = 'done'
        elif i == cur:
            state = 'current'
        else:
            state = 'todo'
        steps.append({
            'key': key,
            'title': title,
            'text': done_text if state != 'todo' else todo_text,
            'state': state,
            'time': reached.get(key) if state != 'todo' else None,
            'is_next': not cancelled and i == cur + 1,
        })

    if cancelled:
        steps.append({
            'key': 'cancelled', 'title': 'Pedido cancelado',
            'text': 'Si tienes dudas, escríbenos por WhatsApp.',
            'state': 'cancelled', 'time': reached.get('cancelled') or timezone.now(),
            'is_next': False,
        })
    return steps
