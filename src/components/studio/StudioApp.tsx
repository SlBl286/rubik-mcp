"use client";

import React, { useState } from "react";
import { LoginScreen, type AuthenticatedUser } from "./LoginScreen";
import { RubikStudio } from "./RubikStudio";

interface StudioAppProps {
  initialUser: AuthenticatedUser | null;
}

export const StudioApp: React.FC<StudioAppProps> = ({ initialUser }) => {
  const [user, setUser] = useState<AuthenticatedUser | null>(initialUser);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  };

  if (!user) {
    return <LoginScreen onSuccess={(u) => setUser(u)} />;
  }

  return <RubikStudio user={user} onLogout={handleLogout} />;
};
