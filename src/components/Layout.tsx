import { Outlet } from 'react-router-dom';
import { useEffect } from 'react';
import { Toaster } from 'sonner';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import ContactWidget from '@/components/ContactWidget';
import { WorkbenchProvider, useWorkbench } from '@/modules/workbench/workbench-context';

function LayoutShell() {
  const { viewMode, dataRevision } = useWorkbench();

  useEffect(() => {
    document.title =
      viewMode === 'firm'
        ? '税智盾 TaxShield AI · 事务所涉税审阅与底稿工作台'
        : '税智盾 TaxShield AI · 企业税务健康自查中心';
  }, [viewMode]);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Toaster position="top-center" richColors />
      <Header />
      <div className="flex-1 w-full">
        <Outlet key={dataRevision} />
      </div>
      <Footer />
      <ContactWidget key={dataRevision} />
    </div>
  );
}

export const Layout = () => (
  <WorkbenchProvider>
    <LayoutShell />
  </WorkbenchProvider>
);
