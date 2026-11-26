{{/* Root path: "" (domain root) or "/prefix" without a trailing slash. */}}
{{- define "acp.rootPath" -}}
{{- $r := trimAll "/" (.Values.rootPath | default "") -}}
{{- if $r }}/{{ $r }}{{ end -}}
{{- end }}

{{/* Gateway listener (sectionName) the routes attach to; "" = every listener.
     Absent (a release upgraded with --reuse-values from 0.1.x) = "https". */}}
{{- define "acp.listener" -}}
{{- $gw := .Values.gateway | default dict -}}
{{- if hasKey $gw "listener" }}{{ $gw.listener | default "" }}{{ else }}https{{ end -}}
{{- end }}

{{/* Whether to add the HTTP->HTTPS redirect route (default on, as in 0.1.x). */}}
{{- define "acp.httpsRedirect" -}}
{{- $gw := .Values.gateway | default dict -}}
{{- if hasKey $gw "httpsRedirect" }}{{ $gw.httpsRedirect }}{{ else }}true{{ end -}}
{{- end }}

{{/* Every hostname the app is served on: the console host, the API host, aliases. */}}
{{- define "acp.hostnames" -}}
{{- $hosts := list .Values.host -}}
{{- if and .Values.apiHost (ne .Values.apiHost .Values.host) }}{{ $hosts = append $hosts .Values.apiHost }}{{ end -}}
{{- range (.Values.hostAliases | default list) }}{{ $hosts = append $hosts . }}{{ end -}}
{{- range $hosts | uniq }}
- {{ . | quote }}
{{- end }}
{{- end }}
