import Link from "next/link";
import { ArrowLeft, CirclePause, ReceiptText } from "lucide-react";

export const metadata = { title: "Paiement interrompu | Fortia Hub" };

export default function PaymentCancelPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl items-center px-4 py-10 sm:px-6 sm:py-16">
      <section aria-labelledby="payment-cancel-title" className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
        <span className="mb-5 inline-flex size-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-900">
          <CirclePause aria-hidden="true" className="size-6" />
        </span>
        <p className="mb-2 text-xs font-extrabold uppercase tracking-widest text-amber-800">Paiement Fortia Hub</p>
        <h1 id="payment-cancel-title" className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Paiement interrompu</h1>
        <p className="mb-6 mt-3 text-sm leading-6 text-slate-700">
          Ce retour ne confirme pas le statut du paiement. Si votre op&eacute;rateur indique un d&eacute;bit,
          v&eacute;rifiez vos commandes avant de r&eacute;essayer.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Link href="/cart" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#e7bb63] px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-amber-300">
            <ArrowLeft aria-hidden="true" className="size-4" /> Retour au panier
          </Link>
          <Link href="/library" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50">
            <ReceiptText aria-hidden="true" className="size-4" /> Ouvrir ma biblioth&egrave;que
          </Link>
        </div>
      </section>
    </main>
  );
}
