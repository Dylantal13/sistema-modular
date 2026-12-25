/**
 * Comprime una imagen seleccionada por el usuario a Data URL (JPEG/PNG)
 * para guardar logos o banners de portada de forma liviana y rápida.
 */
export function compressImageFile(
  file: File,
  opts: { maxWidth?: number; maxHeight?: number; quality?: number; maxBytes?: number } = {},
): Promise<string> {
  const { maxWidth = 1280, maxHeight = 720, quality = 0.84, maxBytes = 10 * 1024 * 1024 } = opts;
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Seleccioná un archivo de imagen (JPG, PNG o WebP)'));
      return;
    }
    if (file.size > maxBytes) {
      const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
      reject(new Error(`La imagen no puede superar los ${mb} MB`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen inválida'));
      img.onload = () => {
        let { width, height } = img;
        const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Error al procesar la imagen'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const isPng = file.type === 'image/png';
        resolve(canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
