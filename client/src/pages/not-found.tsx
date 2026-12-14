import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm text-center">
        <CardContent className="pt-8 pb-7 flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
            <Compass className="h-6 w-6 text-primary" />
          </div>
          <h1 className="text-lg font-extrabold text-foreground">Page not found</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            That link doesn't seem to go anywhere. Head back home to see outings near you.
          </p>
          <Link href="/">
            <Button size="sm" className="mt-1" data-testid="not-found-home">
              Back to Home
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
