import { Disc3 } from 'lucide-react';
import { useEffect, useState } from 'react';

interface AlbumCoverProps {
  src?: string;
  alt: string;
  sizeClass?: string;
  roundedClass?: string;
}

export function AlbumCover({
  src,
  alt,
  sizeClass = 'w-full aspect-square',
  roundedClass = 'rounded-lg',
}: AlbumCoverProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} ${roundedClass} flex items-center justify-center bg-gradient-to-br from-zinc-200 to-zinc-300 dark:from-zinc-800 dark:to-zinc-900 border border-zinc-300/70 dark:border-zinc-700/60 text-zinc-500 dark:text-zinc-400 shrink-0 select-none`}
        aria-label={alt}
      >
        <Disc3 className="w-1/3 h-1/3 opacity-70" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} ${roundedClass} object-cover border border-zinc-200 dark:border-zinc-800 shrink-0 bg-zinc-900`}
    />
  );
}
