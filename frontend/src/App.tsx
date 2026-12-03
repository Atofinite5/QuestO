import React, { useState, useEffect, useCallback } from 'react';
import { MotionConfig, motion, useScroll, useSpring } from 'framer-motion';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { LogoStrip } from './components/landing/LogoStrip';
import { StatsSection } from './components/landing/StatsSection';
import { LogoShowcase } from './components/landing/LogoShowcase';
import { FeaturesSection } from './components/landing/FeaturesSection';
import { HowItWorks } from './components/landing/HowItWorks';
import { TestimonialsSection } from './components/landing/TestimonialsSection';
import { PricingSection } from './components/landing/PricingSection';
import { FaqSection } from './components/landing/FaqSection';
import { FinalCtaSection } from './components/landing/FinalCtaSection';
import { SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';
import { ToastContainer, ToastMessage } from './components/Toast';
import { Footer } from './components/Footer';
import { useTheme } from './contexts/ThemeContext';

export const App: React.FC = () => {
  const { darkMode, toggleTheme } = useTheme();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  const showToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = Math.random().toString(36).substring(2, 9);
    const newToast: ToastMessage = { ...toast, id };
    setToasts((prev) => [...prev, newToast]);

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen overflow-x-clip bg-[#F7F7FB] text-[#141414] font-inter selection:bg-[#5046E5] selection:text-white">
        {/* Top purple scroll-progress bar */}
        <motion.div
          aria-hidden="true"
          style={{ scaleX }}
          className="fixed top-0 left-0 right-0 h-[2.5px] bg-gradient-to-r from-[#5046E5] via-[#818CF8] to-[#5046E5] origin-left z-[70] pointer-events-none"
        />

        {/* 1. Navbar */}
        <Navbar
          onScrollToSection={scrollToSection}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        />

        <main>
          {/* 2. Hero */}
          <Hero onLaunchSandbox={() => scrollToSection('features')} />

          {/* 3. Logo Strip */}
          <LogoStrip />

          {/* 4. Stats */}
          <StatsSection />

          {/* 5. Interactive Brand & Logo Showcase */}
          <LogoShowcase />

          {/* 6. Bento Features */}
          <FeaturesSection />

          {/* 7. How It Works */}
          <HowItWorks />

          {/* 8. Testimonials (placeholder sample cards) */}
          <TestimonialsSection />

          {/* 9. Pricing */}
          <PricingSection />

          {/* 10. FAQ */}
          <FaqSection />

          {/* 11. Final CTA */}
          <FinalCtaSection />
        </main>

        {/* 12. Footer */}
        <Footer />

        {/* ⌘K Command Palette */}
        <CommandPalette
          isOpen={isCommandPaletteOpen}
          onClose={() => setIsCommandPaletteOpen(false)}
          onSelectTab={() => scrollToSection('features')}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onToggleTheme={toggleTheme}
          darkMode={darkMode}
        />

        {/* Settings / Backend Connector Modal */}
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onShowToast={showToast}
        />

        {/* Floating Toast Queue */}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    </MotionConfig>
  );
};

export default App;
