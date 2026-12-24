import { useEffect, useState } from 'react';
import { getAssetObjectUrl } from '../lib/storage/assetRepo';

export function useAssetUrl(assetId?: string): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!assetId) {
      setUrl(null);
      return;
    }
    getAssetObjectUrl(assetId)
      .then((res) => {
        if (active) setUrl(res);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [assetId]);

  return url;
}

export function useBlobUrl(blob?: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => {
      URL.revokeObjectURL(created);
    };
  }, [blob]);

  return url;
}
