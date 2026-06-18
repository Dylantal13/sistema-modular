'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Lock, X, ArrowRight, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  featureName: string;
  requiredPlanName: string;
}

export default function UpgradeModal({ open, onClose, featureName, requiredPlanName }: UpgradeModalProps) {
  const supportLink = 'https://wa.me/5492215951728?text=Hola%2C%20quiero%20hacer%20un%20upgrade%20de%20plan';

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 20 }}
            transition={{ type: 'spring', duration: 0.35 }}
            className="fixed inset-0 z-[101] flex items-center justify-center p-4"
          >
            <div className="bg-navy border border-gold/20 rounded-3xl p-6 max-w-sm w-full shadow-2xl relative">
              <button
                onClick={onClose}
                className="absolute top-4 right-4 p-1 text-ivory/30 hover:text-ivory transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex flex-col items-center text-center gap-4">
                <motion.div
                  animate={{ rotate: [0, -4, 4, -4, 0] }}
                  transition={{ duration: 0.6, repeat: Infinity, repeatDelay: 3 }}
                  className="w-16 h-16 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex items-center justify-center"
                >
                  <Lock className="w-8 h-8 text-amber-400" />
                </motion.div>

                <div>
                  <h3 className="text-lg font-bold text-ivory mb-1">
                    Funcionalidad no disponible
                  </h3>
                  <p className="text-sm text-ivory/50 leading-relaxed">
                    <span className="text-ivory/70 font-medium">{featureName}</span> está disponible en el{' '}
                    <span className="text-amber-400 font-semibold">Plan {requiredPlanName}</span>.
                  </p>
                </div>

                <div className="w-full space-y-2.5">
                  <a
                    href={supportLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 w-full py-2.5 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl transition-colors"
                  >
                    Contactar a soporte <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                  <Link
                    href="/pricing"
                    onClick={onClose}
                    className="flex items-center justify-center gap-2 w-full py-2.5 bg-white/5 hover:bg-white/10 border border-gold/10 text-ivory/70 text-sm font-medium rounded-xl transition-colors"
                  >
                    Ver planes disponibles <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <button
                  onClick={onClose}
                  className="text-xs text-ivory/30 hover:text-ivory/60 transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
