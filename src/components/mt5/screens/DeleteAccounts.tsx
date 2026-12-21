import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { dispatch, useTerminal } from "@/lib/trading/store";
import { useUnlinkFbs } from "../FbsLink";

type Target = "default" | "fbs";

/** Admin removes account cards here without deleting the customer's trading records. */
export function DeleteAccounts() {
  const s = useTerminal();
  const unlink = useUnlinkFbs();
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const linked = s.account.linkedBroker;
  const other = s.account.other;
  const defaultAccount = linked
    ? other?.kind === "sim" ? other : null
    : { name: s.account.name, login: s.account.login, manageHidden: s.account.manageHidden };
  const defaultHidden = defaultAccount?.manageHidden === true;
  const fbsAccount = linked ?? (other?.kind === "fbs" ? other : null);

  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    try {
      if (target === "default") {
        const result = await dispatch({ t: "accountVisibility", hidden: !defaultHidden });
        if (result === null) {
          toast.error("Could not update the account, try again");
          return;
        }
        toast.success(defaultHidden ? "Default account restored" : "Default account deleted from Manage Accounts");
        setTarget(null);
      } else {
        const result = await unlink.mutateAsync();
        if (result.ok) setTarget(null);
      }
    } catch {
      // The unlink hook reports connection failures; keep this dialog open for a retry.
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {defaultAccount && <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <div className="truncate text-[14px] font-medium">Default account</div>
          <div className="truncate text-[12px] text-muted-foreground">{defaultAccount.name} · {defaultAccount.login}</div>
          {defaultHidden && <div className="text-[12px] text-muted-foreground">Deleted from Manage Accounts</div>}
        </div>
        <Button type="button" size="sm" variant={defaultHidden ? "outline" : "destructive"} aria-label={defaultHidden ? "Restore default account" : "Delete default account"} onClick={() => setTarget("default")}>
          {defaultHidden ? <RotateCcw /> : <Trash2 />}{defaultHidden ? "Restore" : "Delete"}
        </Button>
      </div>}
      {fbsAccount && <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <div className="truncate text-[14px] font-medium">FBSS account</div>
          <div className="truncate text-[12px] text-muted-foreground">{fbsAccount.name} · {fbsAccount.login}</div>
        </div>
        <Button type="button" size="sm" variant="destructive" aria-label="Delete FBSS account" onClick={() => setTarget("fbs")}><Trash2 />Delete</Button>
      </div>}
      <p className="text-[12px] text-muted-foreground">Deleting the default account removes its card only; its balance, trades and settings stay saved. Deleting FBSS unlinks it without deleting anything at FBSS.</p>

      <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open && !busy) setTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{target === "fbs" ? "Delete FBSS account?" : defaultHidden ? "Restore default account?" : "Delete default account?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {target === "fbs"
                ? "Its card will disappear from Manage Accounts and the saved link will be removed. Nothing will be deleted at FBSS."
                : defaultHidden
                  ? "Its card will appear in Manage Accounts again."
                  : "Its card will disappear from Manage Accounts. Its balance, trades, history and settings will stay saved."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={target === "default" && defaultHidden ? undefined : "bg-destructive text-destructive-foreground hover:bg-destructive/90"}
              disabled={busy}
              onClick={(event) => { event.preventDefault(); void confirm(); }}
            >
              {busy ? "Please wait…" : target === "default" && defaultHidden ? "Restore account" : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
