import React from 'react';
import { useNavigate } from 'react-router-dom';
import { EstimationModule } from './EstimationModule';

export const EstimationStandaloneRoute: React.FC = () => {
  const navigate = useNavigate();
  return (
    <main className="min-h-screen bg-slate-50 px-3 py-4 sm:px-6 sm:py-7">
      <div className="mx-auto w-full max-w-[1600px]">
        <EstimationModule onBackToDashboard={() => navigate(-1)} />
      </div>
    </main>
  );
};

export default EstimationStandaloneRoute;
