import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CinemaLoader } from '../components/CinemaLoader';
import { useAuth } from '../context/AuthContext';

export const AuthCallbackPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (user) {
      navigate('/', { replace: true });
    } else {
      navigate('/login', { replace: true });
    }
  }, [user, loading, navigate]);

  return (
    <main className="min-h-screen flex items-center justify-center studio-backdrop">
      <div className="panel-3d-elevated rounded-3xl px-10 py-8">
        <CinemaLoader label="Completing sign-in" />
      </div>
    </main>
  );
};
