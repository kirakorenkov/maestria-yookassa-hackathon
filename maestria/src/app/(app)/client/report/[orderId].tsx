import { ReportScreen } from '@/features/reports/ReportScreen';

/**
 * Жалоба клиента на мастера.
 *
 * Маршрут тонкий: весь экран общий на обе роли (features/reports),
 * различается только тем, кого считать второй стороной — а это приходит
 * параметрами от того, кто открыл жалобу.
 */
export default function ClientReportRoute() {
  return <ReportScreen role="client" />;
}
