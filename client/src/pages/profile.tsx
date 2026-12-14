import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LocationPicker } from "@/components/location-picker";
import { AGE_BANDS } from "@/components/onboarding";
import { MapPin, Baby, Ruler, Coins } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { DISTANCE_OPTIONS } from "@/lib/constants";
import type { UserProfile } from "@shared/schema";

export default function ProfilePage() {
  const { data: profile, isLoading, isError, refetch } = useQuery<UserProfile>({ queryKey: ["/api/profile"] });
  const [locOpen, setLocOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5 px-4 py-5">
        <h1 className="font-extrabold text-lg">Settings</h1>
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-32 w-full rounded-xl" />)}
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <div className="flex flex-col gap-5 px-4 py-5">
        <h1 className="font-extrabold text-lg">Settings</h1>
        <div className="flex flex-col items-center text-center py-12 gap-3" data-testid="error-state-profile">
          <p className="text-sm font-bold text-foreground">Couldn't load settings</p>
          <p className="text-xs text-muted-foreground max-w-[280px]">Check your connection and try again.</p>
          <Button variant="secondary" size="sm" onClick={() => refetch()} data-testid="retry-profile">Try again</Button>
        </div>
      </div>
    );
  }

  const updateProfile = async (data: Partial<UserProfile>) => {
    await apiRequest("PUT", "/api/profile", data);
    queryClient.invalidateQueries({ queryKey: ["/api/profile"] });
    queryClient.invalidateQueries({ queryKey: ["/api/events"] });
    queryClient.invalidateQueries({ queryKey: ["/api/places"] });
    queryClient.invalidateQueries({ queryKey: ["/api/featured"] });
  };

  const handleLocationSelect = async (city: { name: string; lat: number; lng: number; currency: string }) => {
    await updateProfile({
      locationCity: city.name,
      locationLat: city.lat,
      locationLng: city.lng,
      preferredCurrency: city.currency,
    });
  };

  const toggleBand = (id: string) => {
    const next = profile.ageBands.includes(id) ? profile.ageBands.filter(b => b !== id) : [...profile.ageBands, id];
    updateProfile({ ageBands: next });
  };

  return (
    <div className="flex flex-col gap-5 px-4 py-5">
      <h1 className="font-extrabold text-lg">Settings</h1>

      {/* Location */}
      <Card className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
            <MapPin className="w-4.5 h-4.5 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-sm">Location</h3>
            <p className="text-xs text-muted-foreground">Events and places near you</p>
          </div>
        </div>
        <Button
          variant="secondary"
          className="w-full justify-start"
          onClick={() => setLocOpen(true)}
          data-testid="profile-location"
        >
          <MapPin className="w-4 h-4 mr-2 text-primary" />
          {profile.locationCity}
        </Button>
      </Card>

      {/* Age bands (multi-select, no names or dates of birth) */}
      <Card className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-[hsl(var(--baby))]/50 flex items-center justify-center">
            <Baby className="w-4.5 h-4.5 text-[hsl(var(--baby-foreground))]" />
          </div>
          <div>
            <h3 className="font-bold text-sm">Ages you're planning for</h3>
            <p className="text-xs text-muted-foreground">Pick any. Leave empty to see everything.</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {AGE_BANDS.map(band => {
            const on = profile.ageBands.includes(band.id);
            return (
              <button
                key={band.id}
                onClick={() => toggleBand(band.id)}
                aria-pressed={on}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border-2 text-left transition-all ${on ? "border-primary bg-primary/5" : "border-border bg-card"}`}
                data-testid={`settings-age-${band.id}`}
              >
                <span className="text-lg">{band.emoji}</span>
                <span className="text-sm font-semibold">{band.label}</span>
                <span className="text-xs text-muted-foreground">{band.range}</span>
                {on && <span className="ml-auto text-primary font-bold" aria-hidden>✓</span>}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-muted-foreground mt-3">
          Saved on our server against a random anonymous ID kept in a cookie in this browser. No account, name or date of birth is needed. Clearing cookies starts you afresh.
        </p>
      </Card>

      {/* Distance radius */}
      <Card className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
            <Ruler className="w-4.5 h-4.5 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-sm">Search radius</h3>
            <p className="text-xs text-muted-foreground">How far to look for events</p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {DISTANCE_OPTIONS.map(d => (
            <Button
              key={d}
              variant={profile.distanceRadius === d ? "default" : "secondary"}
              size="sm"
              onClick={() => updateProfile({ distanceRadius: d })}
              data-testid={`radius-${d}`}
            >
              {d} mi
            </Button>
          ))}
        </div>
      </Card>

      {/* Currency */}
      <Card className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
            <Coins className="w-4.5 h-4.5 text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-sm">Currency</h3>
            <p className="text-xs text-muted-foreground">Shows an approximate conversion when an event uses another currency</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant={profile.preferredCurrency === "GBP" ? "default" : "secondary"}
            size="sm"
            onClick={() => updateProfile({ preferredCurrency: "GBP" })}
            data-testid="currency-gbp"
          >
            {"\u00a3"} GBP
          </Button>
          <Button
            variant={profile.preferredCurrency === "EUR" ? "default" : "secondary"}
            size="sm"
            onClick={() => updateProfile({ preferredCurrency: "EUR" })}
            data-testid="currency-eur"
          >
            {"\u20ac"} EUR
          </Button>
        </div>
      </Card>

      <LocationPicker
        open={locOpen}
        onClose={() => setLocOpen(false)}
        onSelect={handleLocationSelect}
      />
    </div>
  );
}
