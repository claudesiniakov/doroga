// juice_kit: additive fresnel rim (shields, buff auras, pickup highlights). Put it on a slightly larger
// copy of the mesh or as material_overlay.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back, shadows_disabled, fog_disabled;

uniform vec4 rim_color : source_color = vec4(0.35, 0.8, 1.0, 1.0);
uniform float power : hint_range(0.5, 8.0) = 3.0;
uniform float intensity = 1.5;
uniform float pulse_speed = 0.0;

void fragment() {
	float f = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), power);
	float pulse = pulse_speed > 0.0 ? 0.75 + 0.25 * sin(TIME * pulse_speed) : 1.0;
	ALBEDO = rim_color.rgb * intensity * f * pulse;
	ALPHA = clamp(f * rim_color.a, 0.0, 1.0);
}
