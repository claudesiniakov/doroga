// juice_kit: screen-space shockwave ring (refraction of the screen texture). Juice.shockwave() animates
// radius and strength on a full-screen ColorRect in a CanvasLayer; works over 2D and 3D.
shader_type canvas_item;

uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap;
uniform vec2 center = vec2(0.5, 0.5);
uniform float radius = 0.0;
uniform float thickness = 0.07;
uniform float strength = 0.035;
uniform float aspect = 1.7778;
uniform float crest_tint = 0.0;

void fragment() {
	vec2 d = SCREEN_UV - center;
	d.x *= aspect;
	float dist = length(d);
	float band = smoothstep(radius - thickness, radius, dist) * (1.0 - smoothstep(radius, radius + thickness, dist));
	vec2 dir = dist > 0.0001 ? d / dist : vec2(0.0);
	dir.x /= aspect;
	vec3 c = texture(screen_tex, SCREEN_UV - dir * band * strength).rgb;
	COLOR = vec4(c + band * crest_tint, 1.0);
}
