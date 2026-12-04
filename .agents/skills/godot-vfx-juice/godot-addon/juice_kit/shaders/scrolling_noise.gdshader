// juice_kit: two layers of noise scrolling against each other - portals, energy fields, buff columns.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

uniform sampler2D noise_tex : repeat_enable, filter_linear;
uniform vec4 color : source_color = vec4(0.5, 0.75, 1.0, 1.0);
uniform vec2 speed = vec2(0.0, 0.35);
uniform float intensity = 1.5;
uniform float sharpness = 2.0;
uniform float edge_fade = 0.25;

void fragment() {
	float a = texture(noise_tex, UV + TIME * speed).r;
	float b = texture(noise_tex, UV * 1.7 - TIME * speed * 0.6).r;
	float n = pow(clamp(a * b * 2.0, 0.0, 1.0), sharpness);
	float fade = smoothstep(0.0, edge_fade, UV.y) * smoothstep(0.0, edge_fade, 1.0 - UV.y);
	ALBEDO = color.rgb * intensity * n * fade;
	ALPHA = clamp(n * fade * color.a, 0.0, 1.0);
}
