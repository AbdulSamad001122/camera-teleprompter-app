import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TeleprompterScreen } from './src/screens/TeleprompterScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <TeleprompterScreen />
    </SafeAreaProvider>
  );
}
