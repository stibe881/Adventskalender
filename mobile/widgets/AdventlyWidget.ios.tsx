// Advently-Widget für iOS (WidgetKit über expo-widgets, Layout mit SwiftUI-Bausteinen).
// Der Widget-Code läuft isoliert: keine Hooks, kein Netzwerk, keine Werte von aussen –
// alles Nötige kommt über die Props (die App schickt sie) und über `environment`.
import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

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

const AdventlyWidget = (props: WidgetProps, environment: WidgetEnvironment) => {
  'widget';
  // --- Hilfen (müssen innerhalb der Funktion stehen) ---
  const now = environment.date || new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const utc = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const today = iso(now);
  const tomorrow = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const christmas = props.christmas || `${now.getFullYear()}-12-24`;
  const daysLeft = Math.max(0, Math.round((utc(christmas) - utc(today)) / 86400000));

  // --- Inhalt ---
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

  const bg = containerBackground('#14224a', 'widget');
  const gold = '#fbbf24';
  const soft = '#cbd5e1';
  const big = daysLeft === 0 ? '🎄' : String(daysLeft);
  const caption = daysLeft === 0 ? 'Frohe Weihnachten!' : daysLeft === 1 ? 'Mal schlafen bis Weihnachten' : 'Mal schlafen bis Weihnachten';

  const countdown = (size: number) => (
    <VStack alignment="leading" spacing={2}>
      <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(soft)]}>ADVENTLY</Text>
      <Text modifiers={[font({ size, weight: 'bold' }), foregroundStyle(gold)]}>{big}</Text>
      <Text modifiers={[font({ size: 11 }), foregroundStyle('#ffffff')]}>{caption}</Text>
    </VStack>
  );

  if (environment.widgetFamily === 'systemSmall') {
    return (
      <VStack alignment="leading" spacing={6} modifiers={[bg, padding({ all: 4 })]}>
        {countdown(40)}
        <Spacer />
        <Text modifiers={[font({ size: 11 }), foregroundStyle(soft)]}>{lines[0] || 'Öffne die App, um Daten zu laden'}</Text>
      </VStack>
    );
  }

  return (
    <HStack spacing={12} modifiers={[bg, padding({ all: 4 })]}>
      {countdown(46)}
      <Spacer />
      <VStack alignment="leading" spacing={6}>
        {lines.length ? lines.slice(0, 3).map((l, i) => (
          <Text key={i} modifiers={[font({ size: 12 }), foregroundStyle('#ffffff')]}>{l}</Text>
        )) : <Text modifiers={[font({ size: 12 }), foregroundStyle(soft)]}>Öffne die App, um Daten zu laden</Text>}
      </VStack>
    </HStack>
  );
};

export default createWidget<WidgetProps>('AdventlyWidget', AdventlyWidget, {});
