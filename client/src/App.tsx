import { useState } from "react";
import { Switch, Route, Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { Layout } from "@/components/layout";
import { Onboarding, localOnboarded } from "@/components/onboarding";
import HomePage from "@/pages/home";
import ExplorePage from "@/pages/explore";
import FavouritesPage from "@/pages/favourites";
import ProfilePage from "@/pages/profile";
import NotFound from "@/pages/not-found";
import type { UserProfile } from "@shared/schema";

function AppRouter() {
  // First-open screen shows once per visitor: until they save or skip, which is stored
  // server-side (per anonymous visitor) with a local fallback so it never loops.
  const { data: profile, isLoading, isError } = useQuery<UserProfile>({ queryKey: ["/api/profile"] });
  const [dismissed, setDismissed] = useState(false);
  const shouldShowOnboarding = !isLoading && !isError && !!profile && !profile.onboardingDone && !dismissed && !localOnboarded();

  return (
    <Layout>
      {shouldShowOnboarding && profile && (
        <Onboarding profile={profile} onComplete={() => setDismissed(true)} />
      )}
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/explore" component={ExplorePage} />
        <Route path="/favourites" component={FavouritesPage} />
        <Route path="/profile" component={ProfilePage} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <Toaster />
          <Router hook={useHashLocation}>
            <AppRouter />
          </Router>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
