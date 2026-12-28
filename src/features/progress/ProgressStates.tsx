import { Alert, Button, Panel } from "../../components/ui";

export function ProgressLoading({ label }: { label: string }) {
  return (
    <Panel>
      <Alert tone="info">{label}</Alert>
    </Panel>
  );
}

export function ProgressError({ title, onRetry }: { title: string; onRetry?: () => void }) {
  return (
    <Panel>
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">{title}</h2>
        <Alert tone="danger">
          Данните не можаха да се заредят. Провери дали локалната база е достъпна и опитай отново.
        </Alert>
        {onRetry ? (
          <Button variant="secondary" onClick={onRetry}>
            Опитай отново
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}
