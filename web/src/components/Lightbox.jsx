export default function Lightbox({ url, onClose }) {
  if (!url) return null;
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      <img
        src={url}
        alt="图片"
        className="max-h-[88dvh] max-w-full rounded-lg object-contain"
      />
    </div>
  );
}
