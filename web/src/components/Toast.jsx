export default function Toast({ text }) {
  if (!text) return null;
  return (
    <div className="fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-black/80 px-3 py-2 text-[12px] text-white">
      {text}
    </div>
  );
}
