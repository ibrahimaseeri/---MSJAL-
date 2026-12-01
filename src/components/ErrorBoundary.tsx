import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0B0D11] text-[#F1F3F5] flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full rounded-2xl bg-[#13161C] border border-white/[0.1] p-6 flex flex-col gap-4">
            <h1 className="text-lg font-semibold text-white">حدث خطأ غير متوقع</h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              واجه التطبيق مشكلة أثناء تنفيذ العملية. يمكنك إعادة تحميل الصفحة للمتابعة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-xl bg-white text-[#0B0D11] text-sm font-semibold hover:bg-slate-200 transition-colors cursor-pointer w-fit"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
