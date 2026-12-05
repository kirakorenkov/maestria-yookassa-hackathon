const get = id => document.getElementById(id);
const stage = document.querySelector('.showcase-stage');
const cards = [...stage.querySelectorAll('[data-model]')];
const selectedName = get('selected-name');
const selectedPrice = get('selected-price');
const selectedRequest = get('selected-request');
const details = document.querySelector('.product-details');
const photo = get('model-photo');
const photoChoices = get('photo-choices');
const caption = get('photo-caption');
get('local-scenarios').hidden = location.protocol !== 'http:' || location.hostname !== '127.0.0.1';
const pointerMotion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
const reducedGlass = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
const places = ['center', 'right', 'left'];
let selected = cards.findIndex(card => card.getAttribute('aria-pressed') === 'true');
let touchOrigin;
let photos = [];
let photoIndex = 0;

function requestLink(model) {
  return '/requests?' + new URLSearchParams({ model });
}

function select(index) {
  selected = (index + cards.length) % cards.length;
  for (const [position, card] of cards.entries()) {
    card.dataset.place = places[(position - selected + cards.length) % cards.length];
    card.setAttribute('aria-pressed', String(position === selected));
  }
  selectedName.textContent = cards[selected].dataset.name;
  selectedPrice.textContent = cards[selected].dataset.price;
  selectedRequest.href = requestLink(cards[selected].dataset.model);
}

for (const [index, card] of cards.entries()) {
  card.addEventListener('click', () => select(index));
  card.addEventListener('pointermove', event => {
    if (!pointerMotion.matches || reducedGlass.matches || event.pointerType !== 'mouse') return;
    const { left, top, width, height } = card.getBoundingClientRect();
    card.style.setProperty('--look-x', Math.max(0, Math.min(1, (event.clientX - left) / width)));
    card.style.setProperty('--look-y', Math.max(0, Math.min(1, (event.clientY - top) / height)));
  });
  const resetLight = () => {
    card.style.removeProperty('--look-x');
    card.style.removeProperty('--look-y');
  };
  card.addEventListener('pointerleave', resetLight);
  pointerMotion.addEventListener('change', resetLight);
  reducedGlass.addEventListener('change', resetLight);
}

get('previous-model').addEventListener('click', () => select(selected - 1));
get('next-model').addEventListener('click', () => select(selected + 1));
stage.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  select(selected + (event.key === 'ArrowRight' ? 1 : -1));
  cards[selected].focus({ preventScroll: true });
});

stage.addEventListener('touchstart', event => {
  touchOrigin = event.touches.length === 1 ? event.touches[0] : null;
}, { passive: true });
stage.addEventListener('touchend', event => {
  if (!touchOrigin || event.touches.length) return;
  const touch = event.changedTouches[0];
  const distance = touch.clientX - touchOrigin.clientX;
  const rise = touch.clientY - touchOrigin.clientY;
  touchOrigin = null;
  if (Math.abs(distance) < 38 || Math.abs(distance) <= Math.abs(rise)) return;
  event.preventDefault();
  select(selected + (distance < 0 ? 1 : -1));
});
stage.addEventListener('touchcancel', () => { touchOrigin = null; });

function showPhoto(index) {
  photoIndex = (index + photos.length) % photos.length;
  const item = photos[photoIndex];
  photo.src = item.src;
  photo.alt = item.alt;
  photo.dataset.angle = item.angle;
  caption.textContent = item.label;
  for (const [position, button] of [...photoChoices.children].entries()) {
    button.setAttribute('aria-pressed', String(position === photoIndex));
  }
}

get('open-model').addEventListener('click', () => {
  const card = cards[selected];
  const { model, name, price, detail, fabric } = card.dataset;
  const image = card.querySelector('img');
  get('model-title').textContent = name;
  get('model-price').textContent = price;
  get('model-description').textContent = detail;
  get('model-fabric').textContent = fabric;
  get('model-order').href = requestLink(model);
  photos = [
    { label: 'Спереди', angle: 'front', src: image.getAttribute('src'), alt: image.alt },
    { label: 'Со спины', angle: 'back', src: '/atelier-' + model + '-side.webp', alt: name + ', вид со спины' },
    { label: 'Детали', angle: 'detail', src: '/atelier-' + model + '-detail.webp', alt: name + ', ткань и отделка крупным планом' },
  ];
  photoChoices.replaceChildren(...photos.map((item, index) => {
    const button = document.createElement('button');
    const thumbnail = document.createElement('img');
    thumbnail.src = item.src;
    thumbnail.alt = '';
    button.type = 'button';
    button.className = 'photo-choice';
    button.append(thumbnail, item.label);
    button.addEventListener('click', () => showPhoto(index));
    return button;
  }));
  showPhoto(0);
  details.showModal();
});

photoChoices.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  showPhoto(photoIndex + (event.key === 'ArrowRight' ? 1 : -1));
  photoChoices.children[photoIndex].focus();
});

get('seller-link').addEventListener('click', () => {
  details.close();
  get('atelier').focus({ preventScroll: true });
});
