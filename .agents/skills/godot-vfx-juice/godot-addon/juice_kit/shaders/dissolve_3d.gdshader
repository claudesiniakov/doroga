// juice_kit: dissolve for meshes (lit). Juice.dissolve() copies albedo colour/texture from a StandardMaterial3D.
shader_type spatial;
render_mode cull_disabled;

uniform vec4 albedo : source_color = vec4(1.0);
uniform sampler2D albedo_tex : source_color, hint_default_white, filter_linear_mipmap;
uniform sampler2D noise_tex : repeat_enable, filter_linear;
uniform float progress : hint_range(0.0, 1.0) = 0.0;
uniform float edge_width : hint_range(0.0, 0.5) = 0.08;
uniform vec4 edge_color : source_color = vec4(1.0, 0.55, 0.15, 1.0);
uniform float edge_intensity = 3.0;
uniform float noise_scale = 1.0;
uniform float roughness : hint_range(0.0, 1.0) = 0.8;

void fragment() {
	float n = texture(noise_tex, UV * noise_scale).r;
	float t = progress * (1.0 + edge_width);
	if (n < t - edge_width) {
		discard;
	}
	float edge = (1.0 - smoothstep(t - edge_width, t, n)) * step(0.001, progress);
	ALBEDO = albedo.rgb * texture(albedo_tex, UV).rgb;
	ROUGHNESS = roughness;
	EMISSION = edge_color.rgb * edge_intensity * edge;
}
