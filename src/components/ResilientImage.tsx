import { Package } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';

interface ResilientImageProps {
  src?: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallbackTitle?: string;
}

export function ResilientImage({
  src,
  alt,
  className = '',
  style,
  fallbackTitle,
}: ResilientImageProps) {
  const [failed, setFailed] = useState(false);

  // A failed previous URL must not suppress a newly selected/uploaded image.
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-[var(--surface-muted)] text-[var(--ink-muted)] p-6 text-center select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-7 h-7 opacity-55" strokeWidth={1.5} />
        {fallbackTitle && (
          <span className="text-xs font-medium tracking-wide max-w-[18ch] line-clamp-2 opacity-80">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      style={style}
    />
  );
}
