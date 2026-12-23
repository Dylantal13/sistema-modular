'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function PagosRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/settings?section=wallets');
  }, [router]);

  return (
    <div className="h-full flex items-center justify-center p-6 text-xs text-ivory/50">
      Redirigiendo a Configuración → Billeteras...
    </div>
  );
}
