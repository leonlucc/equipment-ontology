# 基础事实映射与规则执行

公共谓词签名以 [core.dl](../assets/core.dl) 为准。

## 基础事实映射

映射前应按[建模规范](specification.md)校验声明及实例。JSON Schema 仅检查结构。属性、变量、操作及参数定义用于校验，不生成实例值或操作执行事实。

- `equipment`、`equipment_type` 分别映射 ABox 设备和 `types` 下的类型 ID；`is_a` 映射从子到父的直接继承，包含省略 `extends` 时补出的根类型边。根类型自身不补边，不把传递闭包写入基础事实；`has_type` 仅映射设备显式类型标签。只有直接标注 `:Equipment` 的设备才产生 `has_type(X,"Equipment")`。查询全部设备可用 `equipment(X)` 或 `instance_of(X,"Equipment")`。
- 每个分组产生 `group_instance(G,N)`（分组 ID、名称）和 `group_type_of(G,T)`（分组 ID、具体类型 ID），包括空组。每个显式成员产生 `member_of(E,G)`（设备 ID、分组 ID）。三者均可直接用 `.output` 输出。
- 分组不产生设备、设备类型、属性或关系事实。只查询直接物理空间时应同时匹配 `member_of(E,G)` 和 `group_type_of(G,"SpaceGroup")`，可再用 `group_instance(G,N)` 取得名称。
- `relationship` 映射全部 ABox 直接关系（组成和专业连接），关系类型取 PG 具体关系标签，抽象根 `RELATIONSHIP` 及其隐式继承仅供校验，不生成额外的边或设备继承事实。关系方向取 `directed` 或 `undirected`，保留声明端点顺序。`relationship_id` 取原生边 ID。
- `equipment_property_*`、`relationship_property_*` 分别映射 ABox 设备静态属性和关系属性，使用对应设备或关系 ID。TBox 类型描述属性不映射为设备属性。标识、关系类型及字符串使用 `symbol`，数值使用 `float`，布尔值使用 `unsigned`（`0` 或 `1`）。多值属性按映射后的值去重，每个不同值生成一条事实，不保留位置或次数。
- `binding_<变量名>` 应单独解析为设备 ID、变量名和外部标识，单独检查，不应作为 `equipment_property_string` 或测点值写入规则基础事实。当前公共谓词未声明绑定谓词，领域规则不应依赖绑定信息。

以[步进电机](../assets/examples/stepper-motor/tbox.yaml)为例，直接继承产生 `is_a("Motor","Equipment")` 和 `is_a("StepperMotor","Motor")`。实例仅标注 `:StepperMotor`，产生 `has_type("motor_001","StepperMotor")`，由规则推导 `instance_of("motor_001","Motor")` 和 `instance_of("motor_001","Equipment")`。绑定 `shaft_speed_actual` 不产生转速数值。

YAML 数值约束和 PG 数值在比较时应采用相同的数值语义。数值映射应符合以下要求：

- 校验工具应采用 IEEE 754 binary64（64 位数值配置），按最近值舍入（中点取偶，round-to-nearest, ties-to-even）转换 YAML 与 PG 数值，不应改变源文件中的原始值及类型。
- 整数值应可由 binary64 精确表示，否则应判定为映射失败。非整数值采用近似数值语义。
- 非有限值、溢出及非零值舍入为零均应判定为映射失败。
- 映射检查应基于 YAML 与 PG 原始数值文本或等价的无损数值表示，不应因低精度解析而丢失检查依据。

数值约束应符合以下要求：

- 非整数工程参数的领域约束应明确比较精度、容差或边界处理约定。
- 规则中的数值常量及比较应遵循上述浮点语义，不保证与精确十进制运算等价。不应将浮点相等直接解释为原始数值精确相等。
- 需要精确整数运算、原始数值精确比较或超出上述精度的约束时，应先扩展映射规范，不应以现有公共数值谓词替代。

## 规则执行约定

- `direct_contains` 和 `connection` 由 `relationship` 派生，分别表示直接物理组成和专业连接（含扩展专业连接）。无向关系不生成反向基础事实。无向连接查询应考虑两个端点次序，端点属性应按原声明位置解释。
- `subtype` 和 `part_of` 分别表示直接或间接类型继承和物理组成；`instance_of` 包含显式及继承推导的实例类型。
- `tbox.dl` 不应直接写入基础事实或使用外部输入、包含文件、外部函数及自定义 I/O 指令。
- `tbox.dl` 可通过普通 `.output` 指定需输出的派生谓词，输出位置应由校验工具管理。
- 规则求值不应依赖声明顺序。校验工具应输出 `violation`、`warning` 及通过 `.output` 指定的派生谓词。
