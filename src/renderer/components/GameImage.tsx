import { useEffect, useState, type ReactNode } from 'react';

interface GameImageProps {
  src?: string;
  alt?: string;
  className?: string;
  fallback: ReactNode;
}

/** Cover image with a local fallback when the art is missing or cannot load. */
export function GameImage({ src, alt = '', className, fallback }: GameImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <div className={`img-fallback${className ? ` ${className}` : ''}`}>{fallback}</div>;
  }

  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
