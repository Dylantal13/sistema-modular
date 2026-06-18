'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useMotionValue, useTransform } from 'framer-motion';
import { Sparkles, Zap, TrendingUp } from 'lucide-react';

const WORDS = ['verdulerías', 'kioscos', 'ferreterías', 'casas de pesca', 'almacenes', 'carnicerías', 'panaderías', 'librerías'];

export default function HeroTypewriter() {
  const [wordIndex, setWordIndex] = useState(0);
  const [displayed, setDisplayed] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Mouse parallax effect
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const rotateX = useTransform(mouseY, [-300, 300], [5, -5]);
  const rotateY = useTransform(mouseX, [-300, 300], [-5, 5]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      mouseX.set(e.clientX - centerX);
      mouseY.set(e.clientY - centerY);
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [mouseX, mouseY]);

  useEffect(() => {
    const currentWord = WORDS[wordIndex];

    if (!isDeleting && displayed === currentWord) {
      const timeout = setTimeout(() => setIsDeleting(true), 2000);
      return () => clearTimeout(timeout);
    }

    if (isDeleting && displayed === '') {
      setIsDeleting(false);
      setWordIndex((prev) => (prev + 1) % WORDS.length);
      return;
    }

    const speed = isDeleting ? 40 : 80;
    const timeout = setTimeout(() => {
      setDisplayed((prev) =>
        isDeleting ? prev.slice(0, -1) : currentWord.slice(0, prev.length + 1),
      );
    }, speed);

    return () => clearTimeout(timeout);
  }, [displayed, isDeleting, wordIndex]);

  return (
    <section ref={containerRef} className="max-w-5xl mx-auto px-6 pt-12 pb-20 text-center relative overflow-hidden">
      {/* Animated background blobs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <motion.div
          className="absolute top-20 -left-20 w-72 h-72 bg-gold/10 rounded-full blur-3xl animate-blob"
          style={{ rotateX, rotateY }}
        />
        <motion.div
          className="absolute bottom-20 -right-20 w-96 h-96 bg-gold/5 rounded-full blur-3xl animate-blob"
          style={{ animationDelay: '2s', rotateX, rotateY }}
        />
      </div>

      {/* Floating decorative icons */}
      <motion.div
        className="absolute top-32 left-10 text-gold/20 animate-float-slow"
        initial={{ opacity: 0, scale: 0 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.5, duration: 0.5 }}
      >
        <Sparkles className="w-8 h-8" />
      </motion.div>
      <motion.div
        className="absolute top-40 right-16 text-gold/20 animate-float"
        initial={{ opacity: 0, scale: 0 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.7, duration: 0.5 }}
      >
        <Zap className="w-6 h-6" />
      </motion.div>
      <motion.div
        className="absolute bottom-32 left-20 text-gold/20 animate-float-slow"
        initial={{ opacity: 0, scale: 0 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.9, duration: 0.5 }}
      >
        <TrendingUp className="w-7 h-7" />
      </motion.div>

      <motion.div
        className="relative z-10"
        style={{ rotateX, rotateY, transformPerspective: 1000 }}
      >
        <motion.p
          className="text-sm text-gold font-semibold mb-6 tracking-wider uppercase"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          Las herramientas que ya usan
        </motion.p>

        <div className="h-20 sm:h-24 flex items-center justify-center mb-6">
          <h2 className="text-4xl sm:text-6xl font-extrabold text-ivory leading-tight">
            <AnimatePresence mode="wait">
              <motion.span
                key={wordIndex}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.4, ease: 'easeOut' }}
                className="text-gradient inline-block"
              >
                {displayed}
                <motion.span
                  animate={{ opacity: [1, 0] }}
                  transition={{ duration: 0.5, repeat: Infinity, repeatType: 'reverse' }}
                  className="text-gold ml-1"
                >
                  |
                </motion.span>
              </motion.span>
            </AnimatePresence>
          </h2>
        </div>

        <motion.p
          className="text-lg text-ivory/60 max-w-2xl mx-auto"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          Más de 500 comercios en Argentina ya confían en Sistema Modular para gestionar su negocio.
        </motion.p>
      </motion.div>
    </section>
  );
}
