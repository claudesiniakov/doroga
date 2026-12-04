// juice_kit: stepped (toon) diffuse with a rim. Starter material for stylized games; tune steps per project.
shader_type spatial;

uniform vec4 albedo : source_color = vec4(1.0);
uniform sampler2D albedo_tex : source_color, hint_default_white, filter_linear_mipmap;
uniform float steps : hint_range(1.0, 8.0) = 3.0;
uniform float shadow_floor : hint_range(0.0, 1.0) = 0.25;
uniform vec4 rim_color : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform float rim_amount : hint_range(0.0, 1.0) = 0.15;

void fragment() {
	ALBEDO = albedo.rgb * texture(albedo_tex, UV).rgb;
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
}

void light() {
	float ndl = clamp(dot(NORMAL, LIGHT), 0.0, 1.0) * ATTENUATION;
	float q = max(floor(ndl * steps + 0.5) / steps, shadow_floor);
	DIFFUSE_LIGHT += ALBEDO * LIGHT_COLOR * q / PI;
	float rim = smoothstep(0.6, 0.7, (1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0)) * ndl);
	DIFFUSE_LIGHT += rim_color.rgb * rim * rim_amount * LIGHT_COLOR / PI;
}
