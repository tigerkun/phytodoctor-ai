import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { getPlantPhoto } from '../utils/plantImage';
import {
  isStoragePhotoRef,
  resolveStorageSignedUrl,
  subscribeSignedUrlCacheReset,
} from '../services/storageService';

export function useResolvedPlantPhoto(
  photoUrl?: string | null,
  speciesName?: string | null,
) {
  const isStorage = isStoragePhotoRef(photoUrl);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [refreshAttempted, setRefreshAttempted] = useState(false);
  const [forceFallback, setForceFallback] = useState(false);
  const [cacheResetTick, setCacheResetTick] = useState(0);

  useEffect(() => {
    return subscribeSignedUrlCacheReset(() => {
      setSignedUrl(null);
      setRefreshAttempted(false);
      setForceFallback(false);
      setCacheResetTick((tick) => tick + 1);
    });
  }, []);

  useEffect(() => {
    let active = true;
    setSignedUrl(null);
    setRefreshAttempted(false);
    setForceFallback(false);

    if (!photoUrl || !isStorage) {
      return;
    }

    resolveStorageSignedUrl(photoUrl)
      .then((url) => {
        if (active) setSignedUrl(url);
      })
      .catch(() => {
        if (active) setSignedUrl(null);
      });

    return () => {
      active = false;
    };
  }, [photoUrl, isStorage, cacheResetTick]);

  const fallbackSrc = getPlantPhoto(null, speciesName);
  let src: string;
  if (forceFallback) {
    src = fallbackSrc;
  } else if (isStorage) {
    if (signedUrl) {
      src = signedUrl;
    } else if (photoUrl && /^https?:\/\//i.test(photoUrl)) {
      // Legacy public URL fallback while transitioning to private bucket.
      src = getPlantPhoto(photoUrl, speciesName);
    } else {
      src = fallbackSrc;
    }
  } else {
    src = getPlantPhoto(photoUrl, speciesName);
  }

  const handleError = () => {
    if (isStorage && photoUrl && !refreshAttempted) {
      setRefreshAttempted(true);
      resolveStorageSignedUrl(photoUrl, { forceRefresh: true })
        .then((refreshed) => {
          if (refreshed && refreshed !== signedUrl) {
            setSignedUrl(refreshed);
          } else {
            setForceFallback(true);
          }
        })
        .catch(() => setForceFallback(true));
      return;
    }
    setForceFallback(true);
  };

  return { src, onError: handleError };
}

interface PlantPhotoProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  photoUrl?: string | null;
  speciesName?: string | null;
  motionProps?: Record<string, unknown>;
}

export function PlantPhoto({
  photoUrl,
  speciesName,
  alt = '',
  motionProps,
  onError,
  ...rest
}: PlantPhotoProps) {
  const resolved = useResolvedPlantPhoto(photoUrl, speciesName);

  const handleError: React.ReactEventHandler<HTMLImageElement> = (e) => {
    resolved.onError();
    onError?.(e);
  };

  if (motionProps) {
    return (
      <motion.img
        src={resolved.src}
        alt={alt}
        onError={handleError}
        {...(motionProps as any)}
        {...(rest as any)}
      />
    );
  }

  return (
    <img
      src={resolved.src}
      alt={alt}
      onError={handleError}
      {...rest}
    />
  );
}
