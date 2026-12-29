import { routes } from '../../lib/navigation/routes';
import { colors } from '@cultuvilla/shared/design-system';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/auth/useAuth';
import { useT } from '../../lib/i18n';
import { useResumePendingLogin } from '../../lib/auth/pendingOtp';
import { useRegisterGate } from '../../lib/auth/RegisterGateContext';
import { useGuestActiveVillage } from '../../lib/village/GuestActiveVillageContext';
import { useMyGroups } from '../../lib/orgs/useMyGroups';
import { noteScreenTap } from '../../lib/observability/screenWait';

export default function TabsLayout() {
  const { user, loading } = useAuth();
  const { t } = useT();
  const gate = useRegisterGate();
  const { guestVillageId } = useGuestActiveVillage();
  // Grupos is a tab only for someone in at least one group.
  const { groups } = useMyGroups(user?.uid ?? null);
  // Here rather than in AuthGate: a launch from a deep link never lands on the
  // tabs, so it keeps its destination.
  useResumePendingLogin(!loading && !user);

  if (loading) return null;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Crossfade between tabs so the shared header/stats/buttons appear to
        // stay put while only the content swaps (village ↔ profile share a layout).
        animation: 'fade',
        tabBarActiveTintColor: colors.light.fg.accent,
        tabBarInactiveTintColor: colors.light.fg.faint,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.explora'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'compass' : 'compass-outline'} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="mi-pueblo"
        options={{
          title: t('tabs.village'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={size} color={color} />
          ),
        }}
        listeners={{
          tabPress: (e) => {
            // A guest who opened a shared village link keeps a viewable active
            // village — let them re-open the tab instead of gating it.
            if (!user && !guestVillageId) {
              e.preventDefault();
              gate.requireAuth(routes.myVillage, t('guest.village'));
              return;
            }
            noteScreenTap('mi_pueblo');
          },
        }}
      />
      <Tabs.Screen
        name="grupos"
        options={{
          title: t('tabs.groups'),
          href: groups.length > 0 ? undefined : null,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'people' : 'people-outline'} size={size} color={color} />
          ),
        }}
        listeners={{ tabPress: () => noteScreenTap('grupos') }}
      />
      <Tabs.Screen
        name="perfil"
        options={{
          title: t('tabs.profile'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={color} />
          ),
        }}
        listeners={{
          tabPress: (e) => {
            if (!user) {
              e.preventDefault();
              gate.requireAuth(routes.profile, t('guest.profile'));
              return;
            }
            noteScreenTap('perfil');
          },
        }}
      />
    </Tabs>
  );
}
