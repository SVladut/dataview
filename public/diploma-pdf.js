import { athleteDisplayName } from './model.js?v=16';

const resultDate = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: 'Europe/Bucharest' });
const width = 1240;
const height = 1754;
const medalColors = { 1: '#875912', 2: '#435973', 3: '#874a35' };

export function diplomaPages(places) {
  return places.filter(({ place }) => Object.hasOwn(medalColors, place)).flatMap(({ place, entrant }) => {
    const members = entrant.members?.length ? entrant.members : [entrant.name];
    return members.map((name, index) => ({
      name: athleteDisplayName(name),
      club: (entrant.memberClubs?.[index] ?? entrant.club) || 'Club neprecizat',
      place,
    }));
  });
}

function drawText(context, value, y, { size, color, width: maxWidth = 930, family = 'Manrope', weight = 700 }) {
  context.fillStyle = color;
  context.textAlign = 'center';
  context.font = `${weight} ${size}px "${family}", Arial, sans-serif`;
  const lines = [''];
  for (const word of value.split(/\s+/)) {
    const index = lines.length - 1;
    const line = lines[index] ? `${lines[index]} ${word}` : word;
    if (lines[index] && context.measureText(line).width > maxWidth) lines.push(word);
    else lines[index] = line;
  }
  lines.forEach((line, index) => context.fillText(line, width / 2, y + index * size * 1.14, maxWidth));
  return y + lines.length * size * 1.14;
}

function drawDiploma(context, page, category, date) {
  const ink = '#182638';
  const muted = '#516176';
  const accent = medalColors[page.place];
  context.fillStyle = '#fffdf8';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#203a58';
  context.lineWidth = 3;
  context.strokeRect(54, 54, width - 108, height - 108);
  context.strokeStyle = '#c2b898';
  context.lineWidth = 1;
  context.strokeRect(68, 68, width - 136, height - 136);
  context.fillStyle = '#b64f64';
  context.fillRect(108, 108, 88, 6);
  context.fillStyle = '#305f93';
  context.fillRect(width - 196, 108, 88, 6);

  const display = 'Barlow Condensed';
  drawText(context, 'VICTORYCUP', 174, { size: 44, color: muted, family: display });
  drawText(context, 'DIPLOMĂ', 360, { size: 136, color: ink, family: display });
  drawText(context, `Locul ${page.place}`, 523, { size: 70, color: accent, family: display });
  const afterName = drawText(context, page.name, 790, { size: 86, color: ink, family: display });
  const afterClub = drawText(context, page.club, afterName + 42, { size: 38, color: muted, weight: 650 });

  const categoryTop = Math.max(1082, afterClub + 82);
  drawText(context, 'CATEGORIE', categoryTop, { size: 25, color: muted });
  const afterCategory = drawText(context, category, categoryTop + 62, { size: 42, color: ink });
  drawText(context, 'DATA REZULTATULUI', afterCategory + 93, { size: 25, color: muted });
  drawText(context, date, afterCategory + 150, { size: 38, color: ink, weight: 650 });
}

function jpegPage(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Pagina diplomei nu a putut fi generată.')), 'image/jpeg', .94);
  });
}

export async function makeDiplomaPdf(pages, category, date) {
  await Promise.allSettled([
    document.fonts.load('700 86px "Barlow Condensed"'),
    document.fonts.load('700 42px Manrope'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  const parts = [];
  const offsets = [0];
  let position = 0;
  function append(...chunks) {
    parts.push(...chunks);
    for (const chunk of chunks) position += typeof chunk === 'string' ? chunk.length : chunk.size ?? chunk.byteLength;
  }
  function object(id, ...chunks) {
    offsets[id] = position;
    append(`${id} 0 obj\n`, ...chunks, '\nendobj\n');
  }

  append('%PDF-1.4\n%', new Uint8Array([226, 227, 207, 211]), '\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const pageIds = pages.map((_, index) => 3 + index * 3);
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] >>`);
  const dateLabel = resultDate.format(date);
  for (const [index, page] of pages.entries()) {
    drawDiploma(context, page, category, dateLabel);
    const image = await jpegPage(canvas);
    const id = pageIds[index];
    const commands = 'q\n595.28 0 0 841.89 0 0 cm\n/Diploma Do\nQ\n';
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Diploma ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream');
    object(id + 2, `<< /Length ${commands.length} >>\nstream\n${commands}endstream`);
  }
  const xref = position;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
