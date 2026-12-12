import { Outlet } from 'react-router-dom';
import { useEffect } from 'react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import ContactWidget from '@/components/ContactWidget';

export const Layout = () => {
  useEffect(() => {
    document.title = '税智盾 TaxShield AI · 企业税务风险自检';
  }, []);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header />
      <div className="flex-1 w-full">
        <Outlet />
      </div>
      <Footer />
      <ContactWidget />
    </div>
  );
};
