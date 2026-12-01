import { Capacitor } from '@capacitor/core';
import { WidgetBridgePlugin } from 'capacitor-widget-bridge';

export interface WidgetSummary {
  safeToSpend: string;
  vaultReserve: string;
  transferredOut: string;
  lastSpend: string;
  updatedAt: string;
}

const WIDGET_GROUP = 'group.com.example.salaryspend';
const WIDGET_DATA_KEY = 'salary_widget_data';
const ANDROID_WIDGET_CLASS = 'com.example.salaryspend.SalaryWidget';

let widgetsRegistered = false;

export async function updateNativeWidget(summary: WidgetSummary): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    if (Capacitor.getPlatform() === 'android' && !widgetsRegistered) {
      await WidgetBridgePlugin.setRegisteredWidgets({
        widgets: [ANDROID_WIDGET_CLASS],
      });
      widgetsRegistered = true;
    }

    await WidgetBridgePlugin.setItem({
      group: WIDGET_GROUP,
      key: WIDGET_DATA_KEY,
      value: JSON.stringify(summary),
    });

    await WidgetBridgePlugin.reloadAllTimelines();
  } catch (error) {
    console.warn('Failed to sync native home-screen widget:', error);
  }
}
