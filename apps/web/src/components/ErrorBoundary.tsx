'use client';

import { Component, ReactNode } from 'react';
import ErrorStatusView from '@/components/ui/ErrorStatusView';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}
interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: Error): State {
    return { hasError: true, message: err.message ?? 'Error desconocido' };
  }

  componentDidCatch(err: Error, info: { componentStack: string }) {
    console.error('[ErrorBoundary]', err, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <ErrorStatusView
          code={500}
          title="Ocurrió un error en esta pantalla"
          description="No pudimos mostrar esta sección correctamente. Tus datos siguen guardados."
          hint="Tocá Reintentar para recargar la vista o volvé al panel principal."
          referenceId={process.env.NODE_ENV !== 'production' ? this.state.message : undefined}
          primaryAction={{ label: 'Reintentar', onClick: this.handleReset, icon: 'retry' }}
        />
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
