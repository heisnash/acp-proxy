import type { RouteDefinition } from '@solidjs/router';
import { useNavigate } from '@solidjs/router';
import { httpStatus } from '@solidjs/web';
import { Button, EmptyState } from '@/components/ui';

/** Catch-all route. `httpStatus(404)` is a no-op under the SPA fallback today. */
export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <div class="min-h-dvh flex items-center justify-center p-6">
      <EmptyState icon="explore_off" title="Page not found" description="That page does not exist.">
        <Button icon="home" class="touch-44" onClick={() => navigate('/')}>
          Back to overview
        </Button>
      </EmptyState>
    </div>
  );
}
