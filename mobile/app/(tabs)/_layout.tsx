import { Tabs } from 'expo-router/js-tabs';
import { Ellipsis, HeartPulse, House, ShoppingBasket, Sparkles } from 'lucide-react-native';

import { GlassTabBar } from '@/components/GlassTabBar';

/** The five tabs. The live connection and the confirm sheet live in the root layout. */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <GlassTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        // See-through scenes: the shared glow background stays visible behind every tab.
        sceneStyle: { backgroundColor: 'transparent' },
        animation: 'fade',
      }}>
      <Tabs.Screen
        name="home"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <House color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="assistant"
        options={{
          title: 'Assistant',
          tabBarIcon: ({ color, size }) => <Sparkles color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="basket"
        options={{
          title: 'Basket',
          tabBarIcon: ({ color, size }) => (
            <ShoppingBasket color={color} size={size} strokeWidth={2} />
          ),
        }}
      />
      <Tabs.Screen
        name="life"
        options={{
          title: 'Life',
          tabBarIcon: ({ color, size }) => <HeartPulse color={color} size={size} strokeWidth={2} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color, size }) => <Ellipsis color={color} size={size} strokeWidth={2} />,
        }}
      />
    </Tabs>
  );
}
