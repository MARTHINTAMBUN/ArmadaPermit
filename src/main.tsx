import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import { AppProvider } from './store';
import { AuthProvider } from './auth';
import { DirectoryProvider } from './directory';
import { NavigationGuardProvider } from './navigation';
import './styles.css';
import './components/notifications.css';
function LoadFailure() {
  return <main className="empty-state"><h1>Halaman gagal dimuat</h1><p>Halaman atau aset aplikasi tidak dapat dimuat. Muat ulang untuk mencoba kembali. Data yang sudah disimpan tidak dihapus; input yang belum disimpan mungkin hilang.</p><button className="button button-primary" onClick={() => window.location.reload()}>Muat ulang aplikasi</button></main>;
}
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  render() { return this.state.error ? <LoadFailure/> : this.props.children; }
}
const router = createBrowserRouter([{ path: '*', errorElement: <LoadFailure/>, element: <NavigationGuardProvider><AuthProvider><DirectoryProvider><AppProvider><App/></AppProvider></DirectoryProvider></AuthProvider></NavigationGuardProvider> }], { future: { v7_relativeSplatPath: true } });
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><RouterProvider router={router} future={{ v7_startTransition: true }}/></ErrorBoundary></React.StrictMode>);
