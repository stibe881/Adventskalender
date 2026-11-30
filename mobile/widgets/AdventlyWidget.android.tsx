// Advently-Widget für Android (App Widget über expo-widgets, Layout mit Jetpack-Compose-Bausteinen).
// Android kennt nur Snapshots (keine Zeitleisten): das Widget zeigt den Stand der letzten App-Öffnung,
// die Tage bis Weihnachten rechnet es aber selbst aus dem aktuellen Datum.
import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, fillMaxSize, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export type WidgetNight = { date: string; title: string; category?: string; minutes?: number };
export type WidgetProps = {
  christmas?: string;
  nights?: WidgetNight[];
  tuerTitle?: string;
  elf?: string;
  planned?: number;
  open?: number;
  unread?: number;
  updatedAt?: string;
  kalender?: { name: string; total: number; opened: number; nextDay: number | null; nextDate: string | null; ready: boolean } | null;
};

const AdventlyWidget = (props: WidgetProps) => {
  'widget';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const utc = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const today = iso(now);
  const tomorrow = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const christmas = props.christmas || `${now.getFullYear()}-12-24`;
  const daysLeft = Math.max(0, Math.round((utc(christmas) - utc(today)) / 86400000));

  const lines: string[] = [];
  const next = (props.nights || []).find((n) => n.date >= tomorrow);
  if (next) {
    const label = next.date === tomorrow ? 'Heute Nacht' : `${Number(next.date.slice(8))}.${Number(next.date.slice(5, 7))}.`;
    lines.push(`🧝 ${label}: ${clip(next.title, 26)}`);
  }
  const k = props.kalender;
  if (k) {
    lines.push(k.ready ? `🚪 Türchen ${k.nextDay} wartet` : k.nextDay ? `🚪 Türchen ${k.nextDay} ab ${k.nextDate}` : `🚪 ${k.opened} von ${k.total} offen`);
  }
  if ((props.unread || 0) > 0) lines.push(`✉️ ${props.unread} neue Post`);

  const big = daysLeft === 0 ? '🎄' : String(daysLeft);
  return (
    <Row modifiers={[fillMaxSize(), background('#14224a'), paddingAll(12)]}>
      <Column>
        <Text color="#cbd5e1" style={{ fontSize: 11, fontWeight: 'bold' }}>ADVENTLY</Text>
        <Text color="#fbbf24" style={{ fontSize: 44, fontWeight: 'bold' }}>{big}</Text>
        <Text color="#ffffff" style={{ fontSize: 11 }}>{daysLeft === 0 ? 'Frohe Weihnachten!' : 'Mal schlafen bis Weihnachten'}</Text>
      </Column>
      <Spacer />
      <Column>
        {lines.length ? lines.slice(0, 3).map((l, i) => (
          <Text key={i} color="#ffffff" style={{ fontSize: 12 }}>{l}</Text>
        )) : <Text color="#cbd5e1" style={{ fontSize: 12 }}>Öffne die App, um Daten zu laden</Text>}
      </Column>
    </Row>
  );
};

export default createWidget<WidgetProps>('AdventlyWidget', AdventlyWidget, {});
