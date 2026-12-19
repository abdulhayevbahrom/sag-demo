export async function prepareProductImage(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('JPG, PNG yoki WebP rasm tanlang.');
  if (file.size > 3 * 1024 * 1024) throw new Error('Rasm hajmi 3 MB dan oshmasin.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi. Qayta tanlang.'));
    reader.readAsDataURL(file);
  });
}
