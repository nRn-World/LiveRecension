const $ = (selector) => document.querySelector(selector);

const STAR_PATH =
  'M12 2.6l2.9 6.06 6.69.96-4.84 4.72 1.14 6.66L12 17.86l-5.99 3.14 1.14-6.66L2.3 9.62l6.69-.96L12 2.6z';

const LABELS = {
  1: 'Inte bra',
  2: 'Kunde varit bättre',
  3: 'Okej',
  4: 'Riktigt bra',
  5: 'Fantastiskt',
};

const ratingWrap = $('#rating');
const ratingLabel = $('#ratingLabel');
const form = $('#reviewForm');
const formView = $('#formView');
const successView = $('#successView');
const errorBox = $('#error');
const nameInput = $('#nameInput');
const textInput = $('#textInput');
const charCount = $('#charCount');
const submitBtn = $('#submitBtn');
const photoInput = $('#photoInput');
const photoAdd = $('#photoAdd');
const photoPreview = $('#photoPreview');
const photoPreviewImage = $('#photoPreviewImage');
const photoRemove = $('#photoRemove');
const photoField = document.querySelector('.photo-field');
const privateInput = $('#privateInput');
const successNote = $('#successNote');
const googleReviewLink = $('#googleReviewLink');

let rating = 0;
let photoDataUrl = null;
let photoBusy = false;
let lastReviewText = '';

ratingWrap.innerHTML = Array.from(
  { length: 5 },
  (_, index) =>
    `<button type="button" class="rate-star" data-value="${index + 1}" aria-label="${
      index + 1
    } stjärnor" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg></button>`,
).join('');

const stars = [...ratingWrap.querySelectorAll('.rate-star')];

function paint(value) {
  stars.forEach((button, index) => {
    button.classList.toggle('is-on', index < value);
    button.setAttribute('aria-pressed', String(index + 1 === value));
  });
}

function setRating(value) {
  rating = value;
  paint(value);
  ratingLabel.textContent = LABELS[value] || 'Välj betyg';
}

stars.forEach((button) => {
  const value = Number(button.dataset.value);

  button.addEventListener('click', () => setRating(value));
  button.addEventListener('mouseenter', () => paint(value));
  button.addEventListener('mouseleave', () => paint(rating));
  button.addEventListener('focus', () => {
    if (!rating) paint(value);
  });
});

textInput.addEventListener('input', () => {
  charCount.textContent = textInput.value.length;
});

/* Frivillig bild – på gästen eller på maten. */

photoAdd.addEventListener('click', () => photoInput.click());

photoInput.addEventListener('change', async () => {
  const file = photoInput.files?.[0];
  if (!file) return;

  errorBox.textContent = '';
  photoBusy = true;
  photoAdd.disabled = true;

  try {
    const prepared = await prepareImage(file);
    if (privateInput.checked) return;
    photoDataUrl = prepared;
    photoPreviewImage.src = photoDataUrl;
    photoPreview.hidden = false;
    photoAdd.hidden = true;
  } catch (error) {
    photoDataUrl = null;
    errorBox.textContent = error.message;
  } finally {
    photoBusy = false;
    photoAdd.disabled = false;
    photoInput.value = '';
  }
});

photoRemove.addEventListener('click', resetPhoto);

privateInput.addEventListener('change', () => {
  const hidden = privateInput.checked;
  photoField.hidden = hidden;
  if (hidden) resetPhoto();
  errorBox.textContent = '';
});

function resetPhoto() {
  photoDataUrl = null;
  photoPreview.hidden = true;
  photoAdd.hidden = false;
  photoAdd.disabled = false;
  photoInput.value = '';
  photoPreviewImage.removeAttribute('src');
}

function prepareImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Välj en bildfil.'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('Bilden är för stor. Välj en bild under 15 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Kunde inte läsa bilden.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Kunde inte läsa bilden. Prova en annan fil.'));
      image.onload = () => {
        try {
          const maxSide = 1400;
          const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));

          const context = canvas.getContext('2d');
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);

          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          reject(new Error('Kunde inte bearbeta bilden.'));
        }
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.textContent = '';

  if (!rating) {
    errorBox.textContent = 'Välj ett betyg först.';
    return;
  }

  const text = textInput.value.trim();
  if (text.length < 2) {
    errorBox.textContent = 'Skriv några ord om din upplevelse.';
    textInput.focus();
    return;
  }

  const hidden = privateInput.checked;

  if (photoBusy && !hidden) {
    errorBox.textContent = 'Vänta tills bilden är klar.';
    return;
  }

  lastReviewText = text;
  submitBtn.disabled = true;
  const submitLabel = submitBtn.querySelector('span');
  const submitText = submitLabel.textContent;
  submitLabel.textContent = 'Skickar…';

  try {
    const response = await fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rating,
        name: nameInput.value.trim(),
        text,
        image: hidden ? null : photoDataUrl,
        hidden,
      }),
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Något gick fel. Försök igen.');

    showSuccess(data.review);
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    submitBtn.disabled = false;
    submitLabel.textContent = submitText;
  }
});

function showSuccess(review) {
  const firstName = review?.author?.split(' ')[0];
  const hidden = Boolean(review?.hidden);
  $('#successTitle').textContent = firstName ? `Tack, ${firstName}!` : 'Tack för ditt betyg!';
  successNote.textContent = hidden
    ? 'Din recension visas inte på skärmen. Tack för att du delar med dig – välkommen åter!'
    : 'Den syns nu på skärmen i restaurangen. Välkommen åter!';
  $('#successStars').innerHTML = Array.from(
    { length: 5 },
    (_, index) =>
      `<svg class="star" style="--i:${index}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`,
  ).join('');

  formView.hidden = true;
  successView.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('#againBtn').addEventListener('click', () => {
  setRating(0);
  resetPhoto();
  privateInput.checked = false;
  photoField.hidden = false;
  lastReviewText = '';
  textInput.value = '';
  nameInput.value = '';
  charCount.textContent = '0';
  errorBox.textContent = '';
  successView.hidden = true;
  formView.hidden = false;
  stars[0]?.focus();
});

googleReviewLink.addEventListener('click', () => {
  if (!lastReviewText) return;
  copyText(lastReviewText);
});

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* faller tillbaka nedan */
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

fetch('/api/feed')
  .then((response) => (response.ok ? response.json() : null))
  .then((feed) => {
    if (!feed?.place) return;
    const fullName = [feed.place.name, feed.place.nameAccent].filter(Boolean).join(' ');
    $('#placeName').textContent = fullName;
    document.title = `Betygsätt ${fullName}`;
    if (feed.place.reviewUrl) googleReviewLink.href = feed.place.reviewUrl;
  })
  .catch(() => {});
