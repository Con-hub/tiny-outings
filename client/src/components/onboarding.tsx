import { useState } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { MapPin, Baby } from "lucide-react";
import type { UserProfile } from "@shared/schema";

export const CITIES = [
  { name: "Belfast", lat: 54.5973, lng: -5.9301, currency: "GBP" },
  { name: "Dublin", lat: 53.3498, lng: -6.2603, currency: "EUR" },
  { name: "Derry", lat: 54.9966, lng: -7.3086, currency: "GBP" },
  { name: "Cork", lat: 51.8985, lng: -8.4756, currency: "EUR" },
  { name: "Galway", lat: 53.2707, lng: -9.0568, currency: "EUR" },
  { name: "Edinburgh", lat: 55.9533, lng: -3.1883, currency: "GBP" },
  { name: "Glasgow", lat: 55.8642, lng: -4.2518, currency: "GBP" },
  { name: "London", lat: 51.5074, lng: -0.1278, currency: "GBP" },
];

export const AGE_BANDS = [
  { id: "baby", label: "Baby", range: "0–12 months", emoji: "👶" },
  { id: "toddler", label: "Toddler", range: "1–3 years", emoji: "🧒" },
  { id: "preschooler", label: "Pre-schooler", range: "3–5 years", emoji: "🎒" },
];

// Local fallback flag so the screen can never re-appear in this browser even if the
// server is briefly unreachable. Holds no personal data.
const FLAG = "tiny-outings.onboarded";
export function localOnboarded(): boolean {
  try { return window.localStorage.getItem(FLAG) === "1"; } catch { return false; }
}
function setLocalOnboarded() { try { window.localStorage.setItem(FLAG, "1"); } catch {} }

interface OnboardingProps {
  profile: UserProfile;
  onComplete: () => void;
}

/** Single, skippable first-open screen: location + age bands (multi-select). */
export function Onboarding({ profile, onComplete }: OnboardingProps) {
  const [bands, setBands] = useState<string[]>([]);
  const [city, setCity] = useState<typeof CITIES[0] | null>(null);
  const [saving, setSaving] = useState(false);

  const toggle = (id: string) => setBands(p => (p.includes(id) ? p.filter(b => b !== id) : [...p, id]));

  const finish = async (save: boolean) => {
    if (saving) return;
    setSaving(true);
    const updates: Partial<UserProfile> = { onboardingDone: true };
    if (save) {
      if (city) Object.assign(updates, { locationCity: city.name, locationLat: city.lat, locationLng: city.lng, preferredCurrency: city.currency });
      if (bands.length) updates.ageBands = bands;
    }
    // Close immediately and optimistically, so skipping can never hang or loop.
    setLocalOnboarded();
    queryClient.setQueryData(["/api/profile"], { ...profile, ...updates });
    onComplete();
    try {
      await apiRequest("PUT", "/api/profile", updates);
    } catch { /* local flag already prevents a repeat; Settings can be used later */ }
    queryClient.invalidateQueries({ queryKey: ["/api/profile"] });
    queryClient.invalidateQueries({ queryKey: ["/api/events"] });
    queryClient.invalidateQueries({ queryKey: ["/api/featured"] });
    queryClient.invalidateQueries({ queryKey: ["/api/places"] });
  };

  return (
    <div className="fixed inset-0 z-[100] bg-background overflow-y-auto" data-testid="onboarding">
      <div className="min-h-full flex flex-col items-center justify-center px-6 py-8 gap-5">
        <div className="flex flex-col items-center gap-2">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-1">
            <span className="text-3xl">👟</span>
          </div>
          <h1 className="font-extrabold text-xl text-center">Welcome to Tiny Outings</h1>
          <p className="text-sm text-muted-foreground text-center max-w-[280px]">
            Calm days out for you and your little one. Two quick choices, or skip and set them up later.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 w-full max-w-xs">
          <div className="flex items-center gap-2">
            <Baby className="w-4 h-4 text-primary" />
            <h2 className="font-bold text-sm">Ages you're planning for</h2>
            <span className="text-[11px] text-muted-foreground ml-auto">Pick any</span>
          </div>
          {AGE_BANDS.map(band => {
            const on = bands.includes(band.id);
            return (
              <button
                key={band.id}
                onClick={() => toggle(band.id)}
                aria-pressed={on}
                className={`flex items-center gap-3 px-4 py-3 rounded-2xl border-2 transition-all text-left w-full ${on ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/30"}`}
                data-testid={`onboarding-age-${band.id}`}
              >
                <span className="text-xl">{band.emoji}</span>
                <div>
                  <p className="font-bold text-sm">{band.label}</p>
                  <p className="text-xs text-muted-foreground">{band.range}</p>
                </div>
                {on && <span className="ml-auto text-primary text-sm font-bold" aria-hidden>✓</span>}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 w-full max-w-xs">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-primary" />
            <h2 className="font-bold text-sm">Where are you based?</h2>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {CITIES.map(c => (
              <button
                key={c.name}
                onClick={() => setCity(c)}
                aria-pressed={city?.name === c.name}
                className={`px-3 py-2.5 rounded-2xl border-2 text-sm font-semibold transition-all ${city?.name === c.name ? "border-primary bg-primary/5 text-foreground" : "border-border bg-card text-muted-foreground hover:border-primary/30"}`}
                data-testid={`onboarding-city-${c.name.toLowerCase()}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-center gap-3 w-full max-w-xs">
          <Button className="w-full" disabled={saving} onClick={() => finish(true)} data-testid="onboarding-done">
            Continue
          </Button>
          <button onClick={() => finish(false)} className="text-sm text-muted-foreground underline underline-offset-2 min-h-[44px]" data-testid="onboarding-skip">
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
