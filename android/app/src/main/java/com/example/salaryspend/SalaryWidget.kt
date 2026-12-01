package com.example.salaryspend

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject

class SalaryWidget : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        private const val PREFS_GROUP = "group.com.example.salaryspend"
        private const val DATA_KEY = "salary_widget_data"
        private const val ADD_EXPENSE_DEEP_LINK = "salaryspend://add-expense"

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val prefs = context.getSharedPreferences(PREFS_GROUP, Context.MODE_PRIVATE)
            val rawJson = prefs.getString(DATA_KEY, null)

            var safeToSpend = "₹50,000"
            var vaultReserve = "₹0"
            var transferredOut = "₹0"
            var lastSpend = "No spends yet"
            var updatedAt = "--:--"

            if (!rawJson.isNullOrBlank()) {
                try {
                    val json = JSONObject(rawJson)
                    val safe = json.optString("safeToSpend", "").trim()
                    val vault = json.optString("vaultReserve", "").trim()
                    val moved = json.optString("transferredOut", "").trim()
                    val last = json.optString("lastSpend", "").trim()
                    val time = json.optString("updatedAt", "").trim()

                    if (safe.isNotEmpty()) safeToSpend = safe
                    if (vault.isNotEmpty()) vaultReserve = vault
                    if (moved.isNotEmpty()) transferredOut = moved
                    if (last.isNotEmpty()) lastSpend = last
                    if (time.isNotEmpty()) updatedAt = time
                } catch (_: Exception) {
                    // Fallback to defaults if widget JSON cannot be parsed
                }
            }

            val views = RemoteViews(context.packageName, R.layout.salary_widget)
            views.setTextViewText(R.id.widget_safe_to_spend, safeToSpend)
            views.setTextViewText(R.id.widget_vault, "Vault: $vaultReserve")
            views.setTextViewText(R.id.widget_transferred, "Moved: $transferredOut")
            views.setTextViewText(R.id.widget_last_spend, lastSpend)
            views.setTextViewText(R.id.widget_time, updatedAt)

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openAppPendingIntent = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, openAppPendingIntent)

            val addExpenseIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse(ADD_EXPENSE_DEEP_LINK),
                context,
                MainActivity::class.java
            ).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val addExpensePendingIntent = PendingIntent.getActivity(
                context,
                1,
                addExpenseIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_add_btn, addExpensePendingIntent)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
