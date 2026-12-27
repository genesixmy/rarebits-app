import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';

// A deployment can replace an older tab's route chunks. Let the owner choose
// when to reload, since there may be unsaved changes elsewhere on the page.
export default class PageBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" className="mx-auto max-w-md space-y-3 p-6 text-center">
          <p>Halaman gagal dimuatkan. Semak sambungan atau muat semula untuk mendapatkan versi terkini.</p>
          <button type="button" className="font-medium text-primary underline" onClick={() => window.location.reload()}>
            Muat semula
          </button>
        </div>
      );
    }

    return (
      <Suspense fallback={
        <div role="status" className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> Memuatkan halaman…
        </div>
      }>
        {this.props.children}
      </Suspense>
    );
  }
}
