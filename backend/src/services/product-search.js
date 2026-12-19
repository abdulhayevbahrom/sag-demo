const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dimension = '(\\d+(?:[.,]\\d+)?)';

export function productSearchConditions(input, categories = []) {
  let text = input.trim();
  const conditions = [];
  const size = text.match(new RegExp(`${dimension}\\s*[xX×]\\s*${dimension}(?:\\s*m)?`, 'i'));
  if (size) {
    conditions.push({ width: Number(size[1].replace(',', '.')), length: Number(size[2].replace(',', '.')) });
    text = text.replace(size[0], ' ');
  } else {
    const namedSize = text.match(new RegExp(`eni\\s*${dimension}\\s*(?:m)?\\s*(?:bo['’‘\\x60]yi|uzunligi)\\s*${dimension}`, 'i'));
    if (namedSize) {
      conditions.push({ width: Number(namedSize[1].replace(',', '.')), length: Number(namedSize[2].replace(',', '.')) });
      text = text.replace(namedSize[0], ' ');
    } else {
      const namedWidth = text.match(new RegExp(`(?:^|\\s)eni\\s*${dimension}(?:\\s*m)?(?=\\s|$)`, 'i'));
      const plainWidth = text.match(new RegExp(`^${dimension}(?:\\s*m)?$`, 'i'));
      const width = namedWidth || (plainWidth && (/[.,]/.test(plainWidth[1]) || plainWidth[1].length < 4) ? plainWidth : null);
      if (width) {
        conditions.push({ width: Number(width[1].replace(',', '.')) });
        text = text.replace(width[0], ' ');
      }
    }
  }
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const width = word.match(/^(\d+(?:[.,]\d+)?)(?:m)?$/i);
    if (width && (/[.,]/.test(width[1]) || width[1].length < 4)) {
      conditions.push({ width: Number(width[1].replace(',', '.')) });
      continue;
    }
    const pattern = { $regex: escapeRegex(word), $options: 'i' };
    const matchingCategories = categories.filter((category) => category.name.toLocaleLowerCase().includes(word.toLocaleLowerCase())).map((category) => category._id);
    conditions.push({ $or: [{ name: pattern }, { barcode: pattern }, { color: pattern }, ...(matchingCategories.length ? [{ category: { $in: matchingCategories } }] : [])] });
  }
  return conditions;
}
