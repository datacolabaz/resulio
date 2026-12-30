import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LocaleProvider, useI18n } from "@/i18n/locale";
import { t } from "@/i18n/messages";
import { canEnter, entryPath, getActiveWorkspaceId, setActiveWorkspaceId, type UiContext } from "@/lib/contexts";
import { lazyPage } from "@/lib/lazyPage";
import { trpc } from "@/lib/trpc";
import { ConfirmHost } from "@/components/ConfirmDialog";
import AdminRoutes from "@/pages/admin/Admin";
import Home from "@/pages/Home";
import NotFound from "@/pages/NotFound";
import { OrganizationAcceptPage } from "@/pages/OrganizationAccept";
import PartnerPage from "@/pages/PartnerPage";
import WelcomePage from "@/pages/WelcomePage";
import { InviteLinkPage, JoinGroupPage, PublicEmailInvitePage, PublicExamPage, PublicMaterialPage, PublicTaskPage } from "@/pages/PublicFlows";
import SettingsPage from "@/pages/SettingsPage";
import { AboutPage, AssessmentPlatformPage, FaqPage, ForTeachersPage } from "@/pages/SitePages";
import { ABOUT, ASSESSMENT_PLATFORM, FAQ_PAGE, FOR_TEACHERS } from "@/seo/pages";
import {
  StudentAssessmentDetail,
  StudentAssessments,
  StudentGroups,
  StudentHome,
  StudentMaterials,
  StudentProgress,
  StudentResultDetail,
  StudentResults,
  StudentTasks,
} from "@/pages/student/StudentPages";
import { StudentLessonDetailPage } from "@/pages/student/StudentLessonDetail";
import { StudentLessonsPage } from "@/pages/student/StudentLessons";
import StudentProfile from "@/pages/student/StudentProfile";
import StudentSession from "@/pages/student/StudentSession";
import { AnalyticsPage } from "@/pages/teacher/Analytics";
import { AssessmentDetailPage, AssessmentsPage } from "@/pages/teacher/Assessments";
import { EditAssessmentPage, NewAssessmentPage } from "@/pages/teacher/ExamBuilder";
import { GroupDetailPage, GroupsPage } from "@/pages/teacher/Groups";
import { LessonDetailPage } from "@/pages/teacher/LessonDetailPage";
import { LessonsPage } from "@/pages/teacher/LessonsPage";
import { AssessmentParticipantsPage } from "@/pages/teacher/Participants";
import { ResultDetailPage, ResultsPage } from "@/pages/teacher/Results";
import TeacherHome from "@/pages/teacher/TeacherHome";
import { AssignmentsPage, LibraryPage, UsagePage } from "@/pages/teacher/TeacherModules";
import { Suspense, useEffect, useRef } from "react";
import { Redirect, Route, Switch, useLocation, useParams } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { NotificationPermissionPrompt } from "./components/NotificationPermissionPrompt";
import { ThemeProvider } from "./contexts/ThemeContext";
import { useAuth } from "./_core/hooks/useAuth";

/** Syllabus screens are code-split: most users never open them, so they stay out of the main bundle. */
const LessonPlayer = lazyPage(() => import("@/pages/student/syllabus/LessonPlayer").then((m) => ({ default: m.LessonPlayer })));
const MySyllabi = lazyPage(() => import("@/pages/student/syllabus/MySyllabi").then((m) => ({ default: m.MySyllabi })));
const SyllabusPathPage = lazyPage(() => import("@/pages/student/syllabus/SyllabusPath").then((m) => ({ default: m.SyllabusPathPage })));
const LessonEditorPage = lazyPage(() => import("@/pages/teacher/syllabus/LessonEditor").then((m) => ({ default: m.LessonEditorPage })));
const PresentModePage = lazyPage(() => import("@/pages/teacher/syllabus/PresentAndPreview").then((m) => ({ default: m.PresentModePage })));
const SyllabusPreviewPage = lazyPage(() => import("@/pages/teacher/syllabus/PresentAndPreview").then((m) => ({ default: m.SyllabusPreviewPage })));
const SyllabusDetailPage = lazyPage(() => import("@/pages/teacher/syllabus/SyllabusDetail").then((m) => ({ default: m.SyllabusDetailPage })));
const SyllabusListPage = lazyPage(() => import("@/pages/teacher/syllabus/SyllabusList").then((m) => ({ default: m.SyllabusListPage })));
const SyllabusImportPage = lazyPage(() => import("@/pages/teacher/syllabus/SyllabusImportPage"));
const PublicSyllabusPage = lazyPage(() => import("@/pages/PublicSyllabusPage"));
const StudentGrowthPage = lazyPage(() => import("@/pages/student/StudentGrowth").then((m) => ({ default: m.StudentGrowthPage })));
const CoachLibraryPage = lazyPage(() => import("@/pages/student/coach/CoachPages").then((m) => ({ default: m.CoachLibraryPage })));
const CoachMaterialPage = lazyPage(() => import("@/pages/student/coach/CoachPages").then((m) => ({ default: m.CoachMaterialPage })));
const CoachTextEditorPage = lazyPage(() => import("@/pages/student/coach/CoachPages").then((m) => ({ default: m.CoachTextEditorPage })));
const CoachTopicPage = lazyPage(() => import("@/pages/student/coach/CoachPages").then((m) => ({ default: m.CoachTopicPage })));
const ConnectClaudePage = lazyPage(() => import("@/pages/ClaudeConnector"));
const CoachSettingsPage = lazyPage(() => import("@/pages/student/coach/CoachPages").then((m) => ({ default: m.CoachSettingsPage })));
const CoachMistakesPage = lazyPage(() => import("@/pages/student/coach/CoachPages").then((m) => ({ default: m.CoachMistakesPage })));
const GrowthReportPage = lazyPage(() => import("@/pages/GrowthReport").then((m) => ({ default: m.GrowthReportPage })));
const CoachSharesPage = lazyPage(() => import("@/pages/teacher/CoachShares").then((m) => ({ default: m.CoachSharesPage })));
const CoachShareViewPage = lazyPage(() => import("@/pages/teacher/CoachShares").then((m) => ({ default: m.CoachShareViewPage })));
const GrowthPage = lazyPage(() => import("@/pages/teacher/growth/GrowthPage").then((m) => ({ default: m.GrowthPage })));
const QuestionImportPage = lazyPage(() => import("@/pages/teacher/QuestionImport").then((m) => ({ default: m.QuestionImportPage })));
const QuestionImportReviewPage = lazyPage(() => import("@/pages/teacher/QuestionImport").then((m) => ({ default: m.QuestionImportReviewPage })));

function PageLoading() {
  return <div role="status" className="p-10 text-center text-muted-foreground">{t("app.loading")}</div>;
}

/**
 * UI gate for one activity context. It only decides what to render; every procedure is
 * authorized again on the server from the user's ownership/membership records.
 */
function Guard({ context, children }: { context: UiContext; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const [location] = useLocation();
  const utils = trpc.useUtils();
  const remember = trpc.auth.setActiveContext.useMutation();
  const allowed = !!user && canEnter(user, context);

  if (allowed && context === "teaching") {
    const current = getActiveWorkspaceId();
    if (!current || !user.workspaces.some((w) => w.id === current)) setActiveWorkspaceId(user.workspaces[0]?.id ?? null);
  }

  useEffect(() => {
    // "partner" is never remembered as the last active space: unlike teaching/learning, it isn't
    // a space of its own to land back in later -- it's one page reachable from inside whichever
    // space (teaching/learning) the user is actually working in (see PartnerPage's `area`).
    // Letting a /partner visit overwrite lastActiveContext would flip the sidebar away from that
    // space the moment this mutation resolves.
    if (!allowed || context === "partner" || user.lastActiveContext === context || remember.isPending) return;
    remember.mutate(
      { context },
      { onSuccess: () => utils.auth.me.setData(undefined, (old) => (old ? { ...old, lastActiveContext: context } : old)) },
    );
  }, [allowed, context, user?.lastActiveContext]);

  if (loading) return <PageLoading />;
  if (!user) return <Redirect to={`/?returnTo=${encodeURIComponent(location + window.location.search)}`} />;
  if (!allowed) return <Redirect to={entryPath(user) === location ? "/welcome" : entryPath(user)} />;
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>;
}

const teacher = (page: React.ReactNode) => () => <Guard context="teaching">{page}</Guard>;
const student = (page: React.ReactNode) => () => <Guard context="learning">{page}</Guard>;
const partner = (page: React.ReactNode) => () => <Guard context="partner">{page}</Guard>;

function LegacySessionRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Redirect to={`/student/sessions/${id}`} />;
}

/**
 * New page → top of the page. Only the pathname counts, so query-string tabs, the question index
 * inside an exam session, autosave, popovers and dialogs never move the viewport. Back/forward
 * keeps the browser's own scroll restoration.
 */
function ScrollReset() {
  const [pathname] = useLocation();
  const previous = useRef(pathname);
  const popped = useRef(false);

  useEffect(() => {
    const onPop = () => {
      popped.current = true;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (popped.current) {
      popped.current = false;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/login" component={Home} />
      <Route path={ABOUT.path} component={AboutPage} />
      <Route path={FAQ_PAGE.path} component={FaqPage} />
      <Route path={ASSESSMENT_PLATFORM.path} component={AssessmentPlatformPage} />
      <Route path={FOR_TEACHERS.path} component={ForTeachersPage} />
      <Route path="/welcome" component={WelcomePage} />
      <Route path="/choose-role">{() => <Redirect to={`/welcome${window.location.search}`} />}</Route>
      <Route path="/join/:inviteCode" component={JoinGroupPage} />
      <Route path="/organization/accept" component={OrganizationAcceptPage} />
      <Route path="/invite/:token" component={PublicEmailInvitePage} />
      <Route path="/g/:token" component={InviteLinkPage} />
      <Route path="/report/:token" component={GrowthReportPage} />
      <Route path="/exam/:shareCode" component={PublicExamPage} />
      <Route path="/task/:shareCode" component={PublicTaskPage} />
      <Route path="/material/:shareCode" component={PublicMaterialPage} />
      <Route path="/syllabus/:code">{() => <Suspense fallback={<PageLoading />}><PublicSyllabusPage /></Suspense>}</Route>
      <Route path="/app">{() => <AppRedirect />}</Route>
      <Route path="/settings" component={SettingsPage} />
      <Route path="/connect/claude" component={ConnectClaudePage} />
      <Route path="/partner">{partner(<PartnerPage />)}</Route>
      <Route path="/admin/*" component={AdminRoutes} />
      <Route path="/admin" component={AdminRoutes} />

      <Route path="/teacher">{teacher(<TeacherHome />)}</Route>
      <Route path="/teacher/coach-shares">{teacher(<CoachSharesPage />)}</Route>
      <Route path="/teacher/coach-shares/:id">{teacher(<CoachShareViewPage />)}</Route>
      <Route path="/teacher/assessments">{teacher(<AssessmentsPage />)}</Route>
      <Route path="/teacher/assessments/new">{teacher(<NewAssessmentPage />)}</Route>
      <Route path="/teacher/assessments/:id/edit">{teacher(<EditAssessmentPage />)}</Route>
      <Route path="/teacher/assessments/:id/participants">{teacher(<AssessmentParticipantsPage />)}</Route>
      <Route path="/teacher/assessments/:id">{teacher(<AssessmentDetailPage />)}</Route>
      <Route path="/teacher/groups">{teacher(<GroupsPage />)}</Route>
      <Route path="/teacher/groups/:id">{teacher(<GroupDetailPage />)}</Route>
      <Route path="/teacher/assignments">{teacher(<AssignmentsPage />)}</Route>
      <Route path="/teacher/syllabus">{teacher(<SyllabusListPage />)}</Route>
      <Route path="/teacher/syllabus/import/:jobId">{teacher(<SyllabusImportPage />)}</Route>
      <Route path="/teacher/syllabus/:id/lessons/:lessonId">{teacher(<LessonEditorPage />)}</Route>
      <Route path="/teacher/syllabus/:id/present/:itemId">{teacher(<PresentModePage />)}</Route>
      <Route path="/teacher/syllabus/:id/preview">{teacher(<SyllabusPreviewPage />)}</Route>
      <Route path="/teacher/syllabus/:id">{teacher(<SyllabusDetailPage />)}</Route>
      <Route path="/teacher/library/import/:id">{teacher(<QuestionImportReviewPage />)}</Route>
      <Route path="/teacher/library/import">{teacher(<QuestionImportPage />)}</Route>
      <Route path="/teacher/library">{teacher(<LibraryPage />)}</Route>
      <Route path="/teacher/results">{teacher(<ResultsPage />)}</Route>
      <Route path="/teacher/results/:id">{teacher(<ResultDetailPage />)}</Route>
      <Route path="/teacher/analytics">{teacher(<AnalyticsPage />)}</Route>
      <Route path="/teacher/growth">{teacher(<GrowthPage />)}</Route>
      <Route path="/teacher/lessons">{teacher(<LessonsPage />)}</Route>
      <Route path="/teacher/lessons/:id">{teacher(<LessonDetailPage />)}</Route>
      <Route path="/teacher/usage">{teacher(<UsagePage />)}</Route>
      <Route path="/teacher/ksq"><Redirect to="/teacher/assessments?type=KSQ" /></Route>
      <Route path="/teacher/bsq"><Redirect to="/teacher/assessments?type=BSQ" /></Route>
      <Route path="/teacher/exams/new"><Redirect to="/teacher/assessments/new" /></Route>
      <Route path="/teacher/exams/*"><Redirect to="/teacher/assessments" /></Route>
      <Route path="/teacher/exams"><Redirect to="/teacher/assessments?type=EXAM" /></Route>
      <Route path="/teacher/profile"><Redirect to="/settings" /></Route>

      <Route path="/student">{student(<StudentHome />)}</Route>
      <Route path="/student/assessments">{student(<StudentAssessments />)}</Route>
      <Route path="/student/assessments/:id">{student(<StudentAssessmentDetail />)}</Route>
      <Route path="/student/sessions/:id">{student(<StudentSession />)}</Route>
      <Route path="/student/assignments">{student(<StudentTasks />)}</Route>
      <Route path="/student/materials">{student(<StudentMaterials />)}</Route>
      <Route path="/student/groups">{student(<StudentGroups />)}</Route>
      <Route path="/student/results">{student(<StudentResults />)}</Route>
      <Route path="/student/results/:id">{student(<StudentResultDetail />)}</Route>
      <Route path="/student/progress">{student(<StudentProgress />)}</Route>
      <Route path="/student/growth">{student(<StudentGrowthPage />)}</Route>
      <Route path="/student/lessons">{student(<StudentLessonsPage />)}</Route>
      <Route path="/student/lessons/:id">{student(<StudentLessonDetailPage />)}</Route>
      <Route path="/student/coach">{student(<CoachLibraryPage />)}</Route>
      <Route path="/student/coach/settings">{student(<CoachSettingsPage />)}</Route>
      <Route path="/student/coach/mistakes">{student(<CoachMistakesPage />)}</Route>
      <Route path="/student/coach/m/:id/text">{student(<CoachTextEditorPage />)}</Route>
      <Route path="/student/coach/m/:id">{student(<CoachMaterialPage />)}</Route>
      <Route path="/student/coach/t/:topicId">{student(<CoachTopicPage />)}</Route>
      <Route path="/student/syllabus">{student(<MySyllabi />)}</Route>
      <Route path="/student/syllabus/:id/lessons/:lessonId">{student(<LessonPlayer />)}</Route>
      <Route path="/student/syllabus/:id">{student(<SyllabusPathPage />)}</Route>
      <Route path="/student/exams"><Redirect to="/student/assessments?type=EXAM" /></Route>
      <Route path="/student/ksq"><Redirect to="/student/assessments?type=KSQ" /></Route>
      <Route path="/student/bsq"><Redirect to="/student/assessments?type=BSQ" /></Route>
      <Route path="/student/exam/:id" component={LegacySessionRedirect} />
      <Route path="/student/library"><Redirect to="/student/materials" /></Route>
      <Route path="/student/profile">{student(<StudentProfile />)}</Route>

      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

/** A suspended account keeps its data but cannot use the app; the server refuses every protected call. */
function SuspendedGate({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  if (user?.accountStatus !== "SUSPENDED") return <>{children}</>;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">{t("app.suspended.title")}</h1>
      <p className="text-muted-foreground">{t("app.suspended.body")}</p>
      <Button variant="outline" onClick={() => logout()}>
        {t("common.logout")}
      </Button>
    </main>
  );
}

function AppRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Redirect to="/" />;
  return <Redirect to={entryPath(user)} />;
}

/**
 * Subscribes to the locale so a language switch re-renders every route in place.
 * Component state (exam answers, form drafts, open dialogs) is preserved because nothing remounts.
 */
function LocalizedApp() {
  useI18n();
  return (
    <>
      <ScrollReset />
      <SuspendedGate>
        <Router />
        <ConfirmHost />
        <NotificationPermissionPrompt />
      </SuspendedGate>
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LocaleProvider>
          <TooltipProvider>
            <Toaster />
            <LocalizedApp />
          </TooltipProvider>
        </LocaleProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
