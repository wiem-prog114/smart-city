import { useLayoutEffect, useRef, useState } from "react";

/** Largeur en pixels d'un élément, suivie au redimensionnement. */
export function useLargeur<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [largeur, setLargeur] = useState(0);
  useLayoutEffect(() => {
    const observateur = new ResizeObserver(([e]) => setLargeur(e!.contentRect.width));
    observateur.observe(ref.current!);
    return () => observateur.disconnect();
  }, []);
  return [ref, largeur] as const;
}
