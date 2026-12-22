import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp } from 'lucide-react';

export const BackToTop: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > 360);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleClick = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="fixed bottom-[148px] sm:bottom-24 right-4 sm:right-5 z-[75] floating-ui no-print">
      <AnimatePresence>
        {visible && (
          <motion.button
            type="button"
            onClick={handleClick}
            initial={{ scale: 0.75, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.75, opacity: 0, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            aria-label="Back To Top"
            title="Back To Top"
            className="w-12 h-12 rounded-2xl btn-3d btn-3d-surface !p-0"
          >
            <ArrowUp size={20} strokeWidth={2.7} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};
