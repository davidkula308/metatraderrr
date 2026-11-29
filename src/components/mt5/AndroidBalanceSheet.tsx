import { ArrowDownToLine, ArrowUpFromLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet, IconBtn } from "./Shell";

export function AndroidBalanceSheet({ onClose }: { onClose: () => void }) {
  return <BottomSheet onClose={onClose}>
    <div className="flex items-center justify-between border-b border-border mx-5 py-2">
      <h2 className="text-[22px] font-medium">Balance</h2>
      <IconBtn label="Close Balance" onClick={onClose}><X className="h-6 w-6 text-muted-foreground" /></IconBtn>
    </div>
    <div className="py-2">
      <Button variant="ghost" asChild className="h-16 w-full justify-start gap-5 rounded-none px-6 text-[20px] font-normal">
        <a href="https://exnessbroker.lovable.app" target="_blank" rel="noopener noreferrer" onClick={onClose}><ArrowDownToLine className="size-6 text-muted-foreground" />Deposit</a>
      </Button>
      <Button variant="ghost" asChild className="h-16 w-full justify-start gap-5 rounded-none px-6 text-[20px] font-normal">
        <a href="https://exnessbroker.lovable.app" target="_blank" rel="noopener noreferrer" onClick={onClose}><ArrowUpFromLine className="size-6 text-muted-foreground" />Withdrawal</a>
      </Button>
    </div>
  </BottomSheet>;
}