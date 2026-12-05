import { athleteDisplayName } from './model.js?v=16';
import { withoutGroupSuffix } from './category-names.js?v=11';

const width = 1754;
const height = 1240;
const pointsToPixels = height / 595.2756;
const rankInkTop = height * (.645 + 2.5 / 210) - 29 * .708 * pointsToPixels;
const rankSize = 43.5;
const medalPlaces = new Set([1, 2, 3]);

export function diplomaPages(places) {
  return places.filter(({ place }) => medalPlaces.has(place)).flatMap(({ place, entrant }) => {
    const members = entrant.members?.length ? entrant.members : [entrant.name];
    return members.map((name, index) => ({
      name: athleteDisplayName(name),
      club: (entrant.memberClubs?.[index] ?? entrant.club) || 'Club neprecizat',
      place,
    }));
  });
}

function drawDiploma(context, page, category) {
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#000000';
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  // Match the server PDF, including the fixed top of the printed rank.
  const rankBaseline = rankInkTop + rankSize * .708 * pointsToPixels;
  const categoryBaseline = rankBaseline + 27 * pointsToPixels;
  for (const [value, baseline, size] of [
    [`Locul ${page.place}`, rankBaseline, rankSize],
    [withoutGroupSuffix(category), categoryBaseline, 30],
    [page.name, categoryBaseline + 34 * pointsToPixels, 32],
  ]) {
    const text = value.trim().replace(/\s+/g, ' ').toLocaleUpperCase('ro-RO');
    const pixels = size * pointsToPixels;
    context.font = `700 ${pixels}px "Barlow Condensed", Arial, sans-serif`;
    const scale = Math.min(1, width * .60 / Math.max(1, context.measureText(text).width));
    context.font = `700 ${pixels * scale}px "Barlow Condensed", Arial, sans-serif`;
    context.fillText(text, width / 2, baseline);
  }
}

export async function diplomaCanvas(page, category) {
  await document.fonts.load('700 64px "Barlow Condensed"');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  drawDiploma(canvas.getContext('2d', { alpha: false }), page, category);
  return canvas;
}

function jpegPage(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Pagina diplomei nu a putut fi generată.')), 'image/jpeg', .94);
  });
}

export async function makeDiplomaPdf(pages, category) {
  await document.fonts.load('700 64px "Barlow Condensed"');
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
  object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None /Duplex /Simplex >> >>');
  const pageIds = pages.map((_, index) => 3 + index * 3);
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] >>`);
  for (const [index, page] of pages.entries()) {
    drawDiploma(context, page, category);
    const image = await jpegPage(canvas);
    const id = pageIds[index];
    const commands = 'q\n841.8898 0 0 595.2756 0 0 cm\n/Diploma Do\nQ\n';
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.8898 595.2756] /Resources << /XObject << /Diploma ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream');
    object(id + 2, `<< /Length ${commands.length} >>\nstream\n${commands}endstream`);
  }
  const xref = position;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
