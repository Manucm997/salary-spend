package com.example.salaryspend

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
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

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val prefs = context.getSharedPreferences(PREFS_GROUP, Context.MODE_PRIVATE)
            val rawJson = prefs.getString(DATA_KEY, null)

            var remainingSalary = "₹50,000"
            var lastSpendText = "No spends yet"
            var updatedAt = "--:--"

            if (!rawJson.isNullOrBlank()) {
                try {
                    val json = JSONObject(rawJson)
                    val remaining = json.optString("remainingSalary", "").trim()
                    val lastAmount = json.optString("lastAmount", "").trim()
                    val spentFor = json.optString("spentFor", "").trim()
                    val time = json.optString("updatedAt", "").trim()

                    if (remaining.isNotEmpty()) {
                        remainingSalary = remaining
                    }
                    if (time.isNotEmpty()) {
                        updatedAt = time
                    }
                    if (lastAmount.isNotEmpty() && spentFor.isNotEmpty() && spentFor != "No expenses yet") {
                        lastSpendText = "Last: $lastAmount ($spentFor)"
                    } else if (spentFor.isNotEmpty()) {
                        lastSpendText = spentFor
                    }
                } catch (_: Exception) {
                    // Fallback to defaults if widget JSON cannot be parsed
                }
            }

            val views = RemoteViews(context.packageName, R.layout.salary_widget)
            views.setTextViewText(R.id.widget_remaining, remainingSalary)
            views.setTextViewText(R.id.widget_last_spend, lastSpendText)
            views.setTextViewText(R.id.widget_time, updatedAt)

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
