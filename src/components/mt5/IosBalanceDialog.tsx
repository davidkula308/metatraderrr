import { Button } from "@/components/ui/button";
import { Dialog, DialogPortal, DialogOverlay, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Content } from "@radix-ui/react-dialog";

export function IosBalanceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogPortal>
      <DialogOverlay className="ios-balance-overlay" />
      <Content className="ios-balance-dialog">
        <DialogTitle className="ios-balance-title">Balance</DialogTitle>
        <DialogDescription className="ios-balance-description">Quickly navigate to account deposit/withdrawal pages on your broker&apos;s website</DialogDescription>
        <div className="ios-balance-actions">
          <Button variant="secondary" asChild><a href="https://exnessbroker.lovable.app" target="_blank" rel="noopener noreferrer" onClick={() => onOpenChange(false)}>Deposit</a></Button>
          <Button variant="secondary" asChild><a href="https://exnessbroker.lovable.app" target="_blank" rel="noopener noreferrer" onClick={() => onOpenChange(false)}>Withdrawal</a></Button>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
        </div>
      </Content>
    </DialogPortal>
  </Dialog>;
}