import { useEffect, useState } from 'react';

const SIZE_CLASS = {
  sm: 'h-8 w-8 text-[13px]',
  md: 'h-9 w-9 text-[14px]',
  lg: 'h-12 w-12 text-[18px]',
};

export default function Avatar({
  url,
  fallback,
  size = 'md',
  tone = 'bot',
  className = '',
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const hasImage = Boolean(url) && !failed;
  const toneClass = tone === 'user' ? 'bg-[#FFB020]' : 'bg-[#12B7F5]';

  return (
    <div
      className={[
        SIZE_CLASS[size] || SIZE_CLASS.md,
        className,
        'grid shrink-0 place-items-center overflow-hidden rounded-[10px] font-semibold text-white',
        hasImage ? 'bg-[#E5E5E5] dark:bg-[#2C2C30]' : toneClass,
      ].join(' ')}
    >
      {hasImage ? (
        <img
          src={url}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        fallback
      )}
    </div>
  );
}
