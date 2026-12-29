import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { HeartPulse } from 'lucide-react';
import { useAuth, useRealtime } from './context/AppProviders';
import { useResource } from './hooks/useResource';
import AppShell from './components/AppShell';
import { ErrorState, PageLoader, Spinner } from './components/ui';
// Auth entry points stay in the initial bundle; everything behind sign-in is split per route
// so the first paint (and each Leaflet/chart/AI page) loads only what it needs.
import Login from './pages/Login';
import RegisterOrganization from './pages/RegisterOrganization';

const AdminOverview = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.AdminOverview })));
const DoctorOverview = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.DoctorOverview })));
const PatientOverview = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.PatientOverview })));
const ReceptionOverview = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.ReceptionOverview })));
const Book = lazy(() => import('./pages/Book'));
const Appointments = lazy(() => import('./pages/Appointments'));
const Records = lazy(() => import('./pages/Records'));
const Queue = lazy(() => import('./pages/Queue'));
const Availability = lazy(() => import('./pages/Availability'));
const FrontDesk = lazy(() => import('./pages/FrontDesk'));
const AdminPeople = lazy(() => import('./pages/AdminPeople'));
const AdminClinics = lazy(() => import('./pages/AdminClinics'));
const AdminAudit = lazy(() => import('./pages/AdminAudit'));
const AdminPrivacy = lazy(() => import('./pages/AdminPrivacy'));
const Profile = lazy(() => import('./pages/Profile'));
const Nearby = lazy(() => import('./pages/Nearby'));
const FindDoctors = lazy(() => import('./pages/FindDoctors'));
const DoctorProfile = lazy(() => import('./pages/DoctorProfile'));
const Billing = lazy(() => import('./pages/Billing'));
const InvoiceDetail = lazy(() => import('./pages/InvoiceDetail'));
const AdminOrganizations = lazy(() => import('./pages/AdminOrganizations'));
const OrgDashboard = lazy(() => import('./pages/OrgDashboard'));
const OrgProfile = lazy(() => import('./pages/OrgProfile'));
const OrgDoctors = lazy(() => import('./pages/OrgDoctors'));
const OrgStaff = lazy(() => import('./pages/OrgStaff'));
const OrgPatients = lazy(() => import('./pages/OrgPatients'));
const AiAssistant = lazy(() => import('./pages/AiAssistant'));
const AiAnalytics = lazy(() => import('./pages/AiAnalytics'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const VerifyEmailChange = lazy(() => import('./pages/VerifyEmailChange'));
const PrivacyNotice = lazy(() => import('./pages/PrivacyNotice'));
const PrivacyRights = lazy(() => import('./pages/PrivacyRights'));

const BILLING_ROLES = ['patient', 'doctor', 'receptionist', 'org_admin', 'admin'];

function BootSplash() {
  return (
    <div className="boot-splash" role="status" aria-label="Loading SmartClinic">
      <div className="boot-orb boot-orb-a" aria-hidden="true" />
      <div className="boot-orb boot-orb-b" aria-hidden="true" />
      <span className="brand-mark brand-mark-xl"><HeartPulse size={34} strokeWidth={2.3} aria-hidden="true" /></span>
      <strong>SmartClinic</strong>
      <span className="boot-sub"><Spinner size={16} /> Preparing your workspace…</span>
    </div>
  );
}

function RouteFallback() {
  return (
    <div className="route-fallback">
      <PageLoader label="Loading…" />
    </div>
  );
}

function RequireAuth() {
  const { user, booting } = useAuth();
  const location = useLocation();
  if (booting) return <BootSplash />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

function RequireRole({ roles, children }) {
  const { user } = useAuth();
  if (!roles.includes(user.role)) return <Navigate to="/app" replace />;
  return children;
}

/**
 * Management pages (doctors, staff, patients, audit) are only meaningful once the
 * organization has been approved. Pending or rejected organizations are sent back
 * to the overview, which explains the review status.
 *
 * The gate fails closed: while the approval status is loading it shows the splash, and if
 * the profile request fails it shows a retryable error instead of rendering the protected
 * page. It never assumes "approved" from missing data.
 */
function RequireApprovedOrg({ children }) {
  const { tick } = useRealtime();
  const profile = useResource('/org/profile', { tick });
  if (profile.loading && !profile.data) return <BootSplash />;
  if (profile.error && !profile.data) {
    return (
      <div className="approval-gate-error">
        <ErrorState
          message="We could not confirm your organization's approval status. Check your connection and try again."
          onRetry={profile.reload}
        />
      </div>
    );
  }
  if (!profile.data) return <BootSplash />;
  if (profile.data.approvalStatus !== 'approved') {
    return <Navigate to="/org" replace />;
  }
  return children;
}

function RoleHome() {
  const { user } = useAuth();
  switch (user.role) {
    case 'doctor': return <DoctorOverview />;
    case 'receptionist': return <ReceptionOverview />;
    case 'admin': return <AdminOverview />;
    case 'org_admin': return <OrgDashboard />;
    default: return <PatientOverview />;
  }
}

export default function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* Public routes */}
        <Route path="/login" element={<Login />} />
        <Route path="/register-organization" element={<RegisterOrganization />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/verify-email-change" element={<VerifyEmailChange />} />
        <Route path="/privacy" element={<PrivacyNotice />} />

        {/* Signed-in shell */}
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/app" replace />} />
            <Route path="/app" element={<RoleHome />} />
            <Route path="/book" element={<RequireRole roles={['patient']}><Book /></RequireRole>} />
            <Route path="/nearby" element={<RequireRole roles={['patient']}><Nearby /></RequireRole>} />
            <Route path="/doctors" element={<RequireRole roles={['patient']}><FindDoctors /></RequireRole>} />
            <Route path="/doctors/:id" element={<RequireRole roles={['patient']}><DoctorProfile /></RequireRole>} />
            <Route path="/appointments" element={<Appointments />} />
            <Route path="/records" element={<RequireRole roles={['patient']}><Records /></RequireRole>} />
            <Route path="/queue" element={<RequireRole roles={['doctor', 'receptionist', 'admin']}><Queue /></RequireRole>} />
            <Route path="/availability" element={<RequireRole roles={['doctor']}><Availability /></RequireRole>} />
            <Route path="/front-desk" element={<RequireRole roles={['receptionist']}><FrontDesk /></RequireRole>} />
            <Route path="/billing" element={<RequireRole roles={BILLING_ROLES}><Billing /></RequireRole>} />
            <Route path="/billing/:id" element={<RequireRole roles={BILLING_ROLES}><InvoiceDetail /></RequireRole>} />
            <Route path="/ai/assistant" element={<RequireRole roles={['patient']}><AiAssistant key="ai-chat" mode="chat" /></RequireRole>} />
            <Route path="/ai/appointment" element={<RequireRole roles={['patient']}><AiAssistant key="ai-appointment" mode="appointment" /></RequireRole>} />
            <Route path="/ai/analytics" element={<RequireRole roles={['admin', 'org_admin']}><AiAnalytics /></RequireRole>} />
            <Route path="/org" element={<RequireRole roles={['org_admin']}><OrgDashboard /></RequireRole>} />
            <Route path="/org/profile" element={<RequireRole roles={['org_admin']}><OrgProfile /></RequireRole>} />
            <Route path="/org/doctors" element={<RequireRole roles={['org_admin']}><RequireApprovedOrg><OrgDoctors /></RequireApprovedOrg></RequireRole>} />
            <Route path="/org/staff" element={<RequireRole roles={['org_admin']}><RequireApprovedOrg><OrgStaff /></RequireApprovedOrg></RequireRole>} />
            <Route path="/org/patients" element={<RequireRole roles={['org_admin']}><RequireApprovedOrg><OrgPatients /></RequireApprovedOrg></RequireRole>} />
            <Route path="/org/audit" element={<RequireRole roles={['org_admin']}><RequireApprovedOrg><AdminAudit /></RequireApprovedOrg></RequireRole>} />
            <Route path="/admin/organizations" element={<RequireRole roles={['admin']}><AdminOrganizations /></RequireRole>} />
            <Route path="/admin/privacy-requests" element={<RequireRole roles={['admin']}><AdminPrivacy /></RequireRole>} />
            <Route path="/users" element={<RequireRole roles={['admin']}><AdminPeople /></RequireRole>} />
            <Route path="/clinics" element={<RequireRole roles={['admin']}><AdminClinics /></RequireRole>} />
            <Route path="/audit" element={<RequireRole roles={['admin']}><AdminAudit /></RequireRole>} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/privacy-rights" element={<PrivacyRights />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </Suspense>
  );
}
